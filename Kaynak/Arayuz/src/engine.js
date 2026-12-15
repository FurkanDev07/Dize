import { gunzipSync } from 'fflate';
import { scripts } from 'dize:assets';
const sources = new Map();
// İşçiler yalnızca uygulamanın içinde paketlenmiş kaynaklardan oluşturulur.
globalThis.MonacoEnvironment = {
  getWorker(_entry, label) {
    const name =
      { javascript: 'ts', typescript: 'ts', scss: 'css', less: 'css', handlebars: 'html', razor: 'html' }[
        label
      ] || label;
    const key = Object.hasOwn(scripts, name) ? name : 'editor';
    if (!sources.has(key)) {
      const raw = atob(scripts[key]),
        buf = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
      const data = gunzipSync(buf);
      sources.set(key, URL.createObjectURL(new Blob([data], { type: 'text/javascript' })));
    }
    return new Worker(sources.get(key), { name: 'Dize: ' + label });
  },
};
