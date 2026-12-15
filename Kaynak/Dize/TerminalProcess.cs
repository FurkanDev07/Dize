using System.Collections.Concurrent;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Dize;

// Windows’un ConPTY arabirimi: CMD / PowerShell gerçek bir konsol görür;
// xterm.js ile UTF-8 ve VT dizileri taşınır. Eşzamanlı pipe G/Ç'si UI'dan ayrıdır.
internal sealed class TerminalProcess : IDisposable
{
    private readonly record struct Input(string? Text, int Columns, int Rows);
    private readonly BlockingCollection<Input> input = new(512);
    private readonly BlockingCollection<string> output = new(96);
    private readonly object consoleLock = new();
    private IntPtr console, process, job;
    private int stopping;
    private long exitedAt;
    internal int? ExitCode { get; private set; }
    internal int Pid { get; private set; }
    private static readonly Encoding Utf8 = new UTF8Encoding(false, false);
    private static Coord Size(int columns, int rows) => new((short)Math.Clamp(columns, 10, 480), (short)Math.Clamp(rows, 3, 180));
    private static void Require(bool ok)
    {
        if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error());
    }

    private static IntPtr CreateSessionJob()
    {
        var handle = CreateJobObjectW(IntPtr.Zero, null);
        Require(handle != IntPtr.Zero);
        try
        {
            JobLimits limits = default;
            limits.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            Require(SetInformationJobObject(handle, 9, ref limits, (uint)Marshal.SizeOf<JobLimits>()));
            return handle;
        }
        catch { CloseHandle(handle); throw; }
    }

    // Python doğrudan, kabuksuz başlar. Onun alt süreçlerini de Dize
    // penceresinin ömrüyle sınırlamak için aynı Windows iş ilkesini kullan.
    internal static SafeFileHandle BindToJob(IntPtr child)
    {
        IntPtr handle = CreateSessionJob();
        try
        {
            Require(AssignProcessToJobObject(handle, child));
            return new SafeFileHandle(handle, ownsHandle: true);
        }
        catch { CloseHandle(handle); throw; }
    }

    internal TerminalProcess(string shell, string? command, string directory, int columns, int rows)
    {
        string file = shell switch
        {
            "cmd" => Path.Combine(Environment.SystemDirectory, "cmd.exe"),
            "powershell" => Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe"),
            _ => throw new InvalidDataException("Bilinmeyen kabuk.")
        };
        if (!File.Exists(file)) throw new InvalidDataException("Seçilen Windows kabuğu bulunamadı: " + file);
        string options = shell == "cmd"
            ? command == null ? "/d" : $"/d /s /c \"{command}\""
            : "-NoLogo -NoProfile" + (command == null ? "" : " -Command " + QuoteArgument(command));
        var line = new StringBuilder($"\"{file}\" {options}");
        SafeFileHandle? hostWrite = null, hostRead = null;
        try
        {
            // Kabuğu çalıştırmadan önce kendi iş nesnesine al. Alt süreçler aynı işte
            // kalır ve yalnız bu oturum kapatıldığında tamamı sonlandırılır.
            job = CreateSessionJob();
            Require(CreatePipe(out var ttyRead, out hostWrite, IntPtr.Zero, 0));
            using (ttyRead)
            {
                Require(CreatePipe(out hostRead, out var ttyWrite, IntPtr.Zero, 0));
                using (ttyWrite)
                {
                    int result = CreatePseudoConsole(Size(columns, rows), ttyRead, ttyWrite, 0, out console);
                    if (result < 0) Marshal.ThrowExceptionForHR(result);
                }
            }
            nuint bytes = 0;
            _ = InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref bytes);
            Require(bytes != 0);
            IntPtr attrs = Marshal.AllocHGlobal(checked((nint)bytes));
            bool allocated = false;
            try
            {
                Require(InitializeProcThreadAttributeList(attrs, 1, 0, ref bytes));
                allocated = true;
                const nuint PseudoConsoleAttribute = 0x00020016;
                Require(UpdateProcThreadAttribute(attrs, 0, PseudoConsoleAttribute, console,
                    (nuint)IntPtr.Size, IntPtr.Zero, IntPtr.Zero));
                StartupInfoEx si = default;
                si.Startup.Cb = (uint)Marshal.SizeOf<StartupInfoEx>();
                si.Attributes = attrs;
                const uint Flags = 0x00080000 | 0x00000004; // EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED
                Require(CreateProcessW(file, line, IntPtr.Zero, IntPtr.Zero, false, Flags,
                    IntPtr.Zero, directory, ref si, out var pi));
                process = pi.Process;
                Pid = (int)pi.ProcessId;
                try
                {
                    Require(AssignProcessToJobObject(job, process));
                    Require(ResumeThread(pi.Thread) != uint.MaxValue);
                }
                catch { TerminateProcess(process, 1); throw; }
                finally { CloseHandle(pi.Thread); }
            }
            finally
            {
                if (allocated) DeleteProcThreadAttributeList(attrs);
                Marshal.FreeHGlobal(attrs);
            }
            var fromConsole = hostRead;
            var toConsole = hostWrite;
            _ = Task.Factory.StartNew(() => ReadLoop(fromConsole), TaskCreationOptions.LongRunning);
            _ = Task.Factory.StartNew(() => WriteLoop(toConsole), TaskCreationOptions.LongRunning);
        }
        catch
        {
            hostWrite?.Dispose();
            hostRead?.Dispose();
            Dispose();
            throw;
        }
    }

    // Tam komut kullanıcının sunucu formundan gelir. PowerShell'e tek bir
    // -Command bağımsız değişkeni geçir; dizin adı kabuk komutuna eklenmez.
    private static string QuoteArgument(string text)
    {
        var result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in text)
        {
            if (c == '\\') { slashes++; continue; }
            bool quotation = c == '"';
            result.Append('\\', quotation ? 2 * slashes + 1 : slashes).Append(c);
            slashes = 0;
        }
        return result.Append('\\', slashes * 2).Append('"').ToString();
    }

    private void ReadLoop(SafeFileHandle handle)
    {
        try
        {
            using var file = new FileStream(handle, FileAccess.Read, 4096, false);
            using var reader = new StreamReader(file, Utf8, false, 8192);
            char[] buffer = new char[8192];
            int n;
            while ((n = reader.Read(buffer, 0, buffer.Length)) != 0)
            {
                string chunk = new(buffer, 0, n);
                // Kullanıcı çok büyük çıktı ürettiğinde sınırsız kuyruk oluşturma.
                while (Volatile.Read(ref stopping) == 0 && !output.TryAdd(chunk, 40)) { }
            }
        }
        catch (Exception ex) when (ex is IOException or ObjectDisposedException or UnauthorizedAccessException) { }
        finally { output.CompleteAdding(); handle.Dispose(); }
    }

    private void WriteLoop(SafeFileHandle handle)
    {
        try
        {
            using var file = new FileStream(handle, FileAccess.Write, 4096, false);
            foreach (var item in input.GetConsumingEnumerable())
            {
                if (Volatile.Read(ref stopping) != 0) return;
                if (item.Text != null)
                {
                    file.Write(Utf8.GetBytes(item.Text));
                    file.Flush();
                }
                else lock (consoleLock)
                {
                    if (console != IntPtr.Zero) ResizePseudoConsole(console, Size(item.Columns, item.Rows));
                }
            }
        }
        catch (Exception ex) when (ex is IOException or ObjectDisposedException or UnauthorizedAccessException) { }
        finally { handle.Dispose(); }
    }

    internal void Send(string text)
    {
        if (text.Length > 262144) throw new InvalidDataException("Tek seferde en fazla 256 Ki karakter gönderin.");
        if (!input.TryAdd(new Input(text, 0, 0))) throw new IOException("Terminal meşgul; biraz bekleyin.");
    }
    internal void Resize(int cols, int rows) => input.TryAdd(new Input(null, cols, rows));

    internal string Drain(out bool ended)
    {
        var result = new StringBuilder();
        while (result.Length < 32768 && output.TryTake(out var part)) result.Append(part);
        if (exitedAt == 0 && WaitForSingleObject(process, 0) == 0)
        {
            exitedAt = Environment.TickCount64;
            if (GetExitCodeProcess(process, out uint code)) ExitCode = unchecked((int)code);
        }
        ended = exitedAt != 0 && output.Count == 0 &&
                (output.IsCompleted || Environment.TickCount64 - exitedAt > 180);
        return result.ToString();
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref stopping, 1) != 0) return;
        input.CompleteAdding();
        if (job != IntPtr.Zero) { TerminateJobObject(job, 1); CloseHandle(job); job = IntPtr.Zero; }
        if (process != IntPtr.Zero) { CloseHandle(process); process = IntPtr.Zero; }
        // ClosePseudoConsole bazı Windows sürümlerinde eşzamanlıdır. Okuyucu
        // etkin kalırken arka planda kapat, pencere döngüsünü bekletme.
        _ = Task.Run(() =>
        {
            lock (consoleLock)
            {
                if (console != IntPtr.Zero) { ClosePseudoConsole(console); console = IntPtr.Zero; }
            }
        });
    }

    [StructLayout(LayoutKind.Sequential)]
    private readonly struct Coord(short x, short y) { public readonly short X = x, Y = y; }
    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfo
    {
        internal uint Cb;
        internal IntPtr Reserved, Desktop, Title;
        internal uint X, Y, XSize, YSize, XCountChars, YCountChars, FillAttribute, Flags;
        internal ushort ShowWindow, Reserved2Size;
        internal IntPtr Reserved2, StdInput, StdOutput, StdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfoEx { internal StartupInfo Startup; internal IntPtr Attributes; }
    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInfo { internal IntPtr Process, Thread; internal uint ProcessId, ThreadId; }
    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits
    {
        internal long ProcessTime, JobTime;
        internal uint Flags;
        internal nuint MinWorkingSet, MaxWorkingSet;
        internal uint ActiveProcesses;
        internal nuint Affinity;
        internal uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct JobLimits
    {
        internal BasicLimits Basic;
        internal ulong Reads, Writes, Other, ReadBytes, WriteBytes, OtherBytes;
        internal nuint ProcessMemory, JobMemory, MaxProcessMemory, MaxJobMemory;
    }
    private const string Kernel = "kernel32.dll";
    [DllImport(Kernel, SetLastError = true)] private static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, IntPtr security, uint size);
    [DllImport(Kernel, ExactSpelling = true)] private static extern int CreatePseudoConsole(Coord size, SafeFileHandle read, SafeFileHandle write, uint flags, out IntPtr handle);
    [DllImport(Kernel, ExactSpelling = true)] private static extern int ResizePseudoConsole(IntPtr handle, Coord size);
    [DllImport(Kernel, ExactSpelling = true)] private static extern void ClosePseudoConsole(IntPtr handle);
    [DllImport(Kernel, SetLastError = true)] private static extern bool InitializeProcThreadAttributeList(IntPtr attrs, uint count, uint flags, ref nuint size);
    [DllImport(Kernel, SetLastError = true)] private static extern bool UpdateProcThreadAttribute(IntPtr attrs, uint flags, nuint attribute, IntPtr value, nuint size, IntPtr previous, IntPtr returnedSize);
    [DllImport(Kernel)] private static extern void DeleteProcThreadAttributeList(IntPtr attrs);
    [DllImport(Kernel, CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr security, IntPtr threadSecurity,
        bool inheritHandles, uint flags, IntPtr environment, string directory, ref StartupInfoEx startup, out ProcessInfo info);
    [DllImport(Kernel, CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] private static extern IntPtr CreateJobObjectW(IntPtr attrs, string? name);
    [DllImport(Kernel, SetLastError = true)] private static extern bool SetInformationJobObject(IntPtr job, int category, ref JobLimits config, uint size);
    [DllImport(Kernel, SetLastError = true)] private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport(Kernel)] private static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport(Kernel)] private static extern bool TerminateProcess(IntPtr process, uint code);
    [DllImport(Kernel, SetLastError = true)] private static extern uint ResumeThread(IntPtr thread);
    [DllImport(Kernel)] private static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport(Kernel)] private static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);
    [DllImport(Kernel)] private static extern bool CloseHandle(IntPtr handle);
}
