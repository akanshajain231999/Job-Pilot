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

  try {
    const file = toFile();

    // 1. Real file input (explicit selector, else first resume-ish file input).
    const kindRe = new RegExp(arg.kind === 'cover' ? 'cover' : 'resume|cv', 'i');
    const explicit = arg.inputSelector ? (document.querySelector(arg.inputSelector) as HTMLInputElement | null) : null;
    const labeled = (Array.from(document.querySelectorAll('input[type="file"]')) as HTMLInputElement[])
      .find((i) => kindRe.test(`${i.name} ${i.id}`)) ?? null;
    const fallback = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    const input: HTMLInputElement | null = explicit ?? labeled ?? fallback;

    if (input) {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (input.files.length > 0) return { kind: arg.kind, status: 'attached', method: 'input' };
    }

    // 2. Drop zone.
    const zone = document.querySelector('[data-drop], .dropzone, [class*="drop" i]') as HTMLElement | null;
    if (zone) {
      const dt = new DataTransfer();
      dt.items.add(file);
      for (const t of ['dragenter', 'dragover', 'drop'] as const) {
        zone.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
      const fileInputNow = document.querySelector('input[type="file"]') as HTMLInputElement | null;
      if (fileInputNow?.files?.length) return { kind: arg.kind, status: 'attached', method: 'drop' };
    }

    // 3. Manual fallback.
    return { kind: arg.kind, status: 'manual', reason: 'no programmatic target accepted the file' };
  } catch (e) {
    return { kind: arg.kind, status: 'manual', reason: String((e as Error)?.message ?? e) };
  }
}
