// Self-contained: injected via executeScript({ func: attachFile, args: [arg] }).
// No imports. Decision tree: real file input -> DataTransfer; else drop zone ->
// synthetic drop; else report 'manual'. arg.base64 is the PDF; kind is resume|cover.

export function attachFile(arg: { kind: 'resume' | 'cover'; fileName: string; base64: string; inputSelector?: string }):
  { kind: 'resume' | 'cover'; status: 'attached' | 'manual'; method?: 'input' | 'drop'; reason?: string } {

  const toFile = (): File => {
    const bin = atob(arg.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], arg.fileName, { type: 'application/pdf' });
  };

  // Use the native HTMLInputElement.files setter to bypass any React or
  // library override of the descriptor (react-dropzone, react-hook-form, etc.).
  // Some libraries replace the setter with a no-op so they can route uploads
  // through their own state — calling the prototype setter directly avoids that.
  function setNativeFiles(input: HTMLInputElement, fileList: FileList): void {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
    try {
      if (setter) setter.call(input, fileList);
      else input.files = fileList;
    } catch {
      try { Object.defineProperty(input, 'files', { value: fileList, configurable: true, writable: true }); }
      catch { /* truly read-only; give up on this input */ }
    }
  }

  function trySetOn(input: HTMLInputElement, file: File): number {
    const dt = new DataTransfer();
    dt.items.add(file);
    setNativeFiles(input, dt.files);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.files?.length ?? 0;
  }

  try {
    const file = toFile();
    const allFileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    const kindRe = arg.kind === 'cover'
      ? /\bcover\b/i
      : /\b(resume|cv|curriculum)\b/i;

    // Candidate ordering: explicit selector first, then inputs whose
    // name/id/label hints match the kind, then ALL remaining file inputs.
    // Pure dedupe via Set so we never try the same input twice.
    const seen = new Set<HTMLInputElement>();
    const candidates: HTMLInputElement[] = [];
    const push = (i: HTMLInputElement | null): void => { if (i && !seen.has(i)) { seen.add(i); candidates.push(i); } };

    if (arg.inputSelector) push(document.querySelector<HTMLInputElement>(arg.inputSelector));
    for (const i of allFileInputs) {
      const hay = `${i.name} ${i.id} ${i.getAttribute('aria-label') ?? ''}`;
      if (kindRe.test(hay)) push(i);
    }
    for (const i of allFileInputs) push(i);

    let triedCount = 0;
    let lastLen = -1;
    for (const input of candidates) {
      triedCount++;
      lastLen = trySetOn(input, file);
      if (lastLen > 0) return { kind: arg.kind, status: 'attached', method: 'input' };
    }

    // Drop zone fallback (some libraries listen here even when the input
    // setter is locked down).
    const zone = document.querySelector<HTMLElement>('[data-drop], .dropzone, [class*="drop" i]');
    if (zone) {
      const dt = new DataTransfer();
      dt.items.add(file);
      for (const t of ['dragenter', 'dragover', 'drop'] as const) {
        zone.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
      const anyInput = document.querySelector<HTMLInputElement>('input[type="file"]');
      if ((anyInput?.files?.length ?? 0) > 0) return { kind: arg.kind, status: 'attached', method: 'drop' };
    }

    const reason = triedCount === 0
      ? 'no file inputs found on page'
      : `${triedCount} input(s) tried; none accepted the file (last files.length=${lastLen})`;
    return { kind: arg.kind, status: 'manual', reason };
  } catch (e) {
    return { kind: arg.kind, status: 'manual', reason: String((e as Error)?.message ?? e) };
  }
}
