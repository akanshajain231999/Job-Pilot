// esbuild's base64 loader turns a `.ttf` import into a base64 string. The
// offscreen renderer feeds these strings to pdfmake's virtual file system so the
// embeddable serif (Tinos) ships inside the bundle — no network, no font hosting.
declare module '*.ttf' {
  const base64: string;
  export default base64;
}
