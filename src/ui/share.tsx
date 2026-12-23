/**
 * Dateien ausgeben. Erst wird die Datei erzeugt, dann öffnet ein eigener Tipp das Teilen-Menü.
 * iOS erlaubt das Teilen-Menü nämlich nur unmittelbar nach einem Tipp.
 */
import { useState } from 'preact/hooks';
import { Icon } from './icons';
import { Sheet, toast } from './kit';

export interface Ready {
  file: File;
  title: string;
  hint?: string;
  onDelivered?: () => void;
}

export const makeFile = (data: BlobPart, name: string, type: string): File => new File([data], name, { type });

const canShare = (file: File): boolean => {
  try {
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
};

/**
 * Öffnet das Teilen-Menü sofort. Muss direkt im Tipp aufgerufen werden, sonst sperrt iOS es.
 * 'fallback': Dieses Gerät kann die Datei nicht teilen, dann hilft das Fenster mit „Herunterladen“.
 */
export async function shareNow({ file, onDelivered }: Ready): Promise<'done' | 'cancelled' | 'fallback'> {
  if (!canShare(file)) return 'fallback';
  try {
    await navigator.share({ files: [file] });
  } catch (e) {
    return (e as Error).name === 'AbortError' ? 'cancelled' : 'fallback';
  }
  onDelivered?.();
  return 'done';
}

export function ShareSheet({ ready, onClose }: { ready: Ready; onClose: () => void }) {
  const { file, title, hint, onDelivered } = ready;
  const [busy, setBusy] = useState(false);
  const share = canShare(file);
  const done = () => {
    onDelivered?.();
    onClose();
  };
  const download = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    done();
  };
  const open = async () => {
    setBusy(true);
    try {
      await navigator.share({ files: [file] });
      done();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast('Das Teilen-Menü ließ sich nicht öffnen. Nutze „Herunterladen“.', true);
    }
    setBusy(false);
  };
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <>
          {share && <button type="button" class="btn primary" disabled={busy} onClick={open}><Icon name="share" size={20} /> Sichern oder senden</button>}
          <button type="button" class={`btn ${share ? '' : 'primary'}`} onClick={download}>Herunterladen</button>
        </>
      }
    >
      <p class="file"><Icon name="sheet" /> <span>{file.name}<small>{Math.max(1, Math.round(file.size / 1024))} KB</small></span></p>
      {hint && <p class="muted">{hint}</p>}
    </Sheet>
  );
}
