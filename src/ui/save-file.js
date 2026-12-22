// Hands a finished file to the person. Inside Claude the page asks Claude to
// save it; on iPhone and iPad elsewhere it opens the share sheet; otherwise it
// is a normal download. Returns false if they backed out.
export async function saveFile(filename, blob) {
  if (window.claude?.use) {
    const downloads = await window.claude.use('downloads');
    if (downloads) {
      try { await downloads.save({ filename, data: blob }); return true; } catch (e) {
        if (e.code === 'declined') return false;
        throw new Error(e.code === 'rate_limited' ? 'A save is already open. Finish it, then try again.' : `The file could not be saved here (${e.code}).`);
      }
    }
    throw new Error('This view cannot save files.');
  }
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) {
      if (e.name === 'AbortError') return false;
      // fall through to a normal download
    }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
