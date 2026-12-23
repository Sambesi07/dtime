import { useEffect, useMemo, useState } from 'preact/hooks';
import { deDate, kw, WEEKDAYS_SHORT } from '../core/format';
import { backupDue, snoozeUntil } from '../core/backup';
import { dateOf, weekday } from '../core/time';
import * as store from '../data/store';
import { Icon, Logo, type IconName } from './icons';
import { Asker, DataContext, errorText, run, Sheet, toast, Toaster, useEvaluation, useNow, useSheetOpen } from './kit';
import { applyUpdate, isIos, isStandalone, useUpdateReady } from './pwa';
import { ShareSheet, shareNow, type Ready } from './share';
import { backupFile, Einstellungen } from './tabs/Einstellungen';
import { Erfassung } from './tabs/Erfassung';
import { Kalender } from './tabs/Kalender';
import { Nachweis } from './tabs/Nachweis';
import { Uebersicht } from './tabs/Uebersicht';

type Tab = 'zeit' | 'kalender' | 'uebersicht' | 'nachweis' | 'einstellungen';
const TABS: [Tab, string, IconName][] = [
  ['zeit', 'Zeiterfassung', 'timer'],
  ['kalender', 'Kalender', 'calendar'],
  ['uebersicht', 'Übersicht', 'chart'],
  ['nachweis', 'Nachweis', 'sheet'],
  ['einstellungen', 'Einstellungen', 'gear'],
];

export function App() {
  const [data, setData] = useState(store.getState());
  const [failed, setFailed] = useState('');
  const [tab, setTab] = useState<Tab>('zeit');
  const [help, setHelp] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
  const [sharing, setSharing] = useState(false);
  // Fälligkeit wird nur beim Öffnen geprüft, damit der Hinweis nie mitten in der Bedienung auftaucht
  const [openedAt, setOpenedAt] = useState(Date.now);
  const now = useNow(20_000);
  const ev = useEvaluation(data, now);
  const update = useUpdateReady();
  const sheetOpen = useSheetOpen();

  const load = () => {
    setFailed('');
    store.refresh().catch((e) => setFailed(errorText(e)));
  };
  useEffect(() => {
    const off = store.subscribe(() => setData(store.getState()));
    load();
    const back = () => {
      if (document.hidden) return;
      setOpenedAt(Date.now());
      store.refresh().catch(() => {});
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      off();
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  const dueOnOpen = useMemo(() => !!data && backupDue(data, openedAt), [openedAt, !data]);
  const ctx = useMemo(() => (data && ev ? { data, ev } : null), [data, ev]);
  if (failed) {
    return (
      <div class="fatal">
        <Logo />
        <p>Die gespeicherten Daten lassen sich gerade nicht öffnen. Schließe die App ganz und öffne sie neu. Im privaten Modus von Safari funktioniert DTime nicht zuverlässig.</p>
        <button type="button" class="btn primary" onClick={load}>Noch einmal versuchen</button>
      </div>
    );
  }
  if (!ctx) return <div class="fatal"><Logo /></div>;

  const { meta } = ctx.data;
  const showHint = help || (!meta.installHintSeen && isIos() && !isStandalone());
  const backupNow = async () => {
    const file = backupFile(ctx.data);
    setSharing(true);
    const result = await shareNow(file);
    setSharing(false);
    if (result === 'fallback') setReady(file);
    if (result === 'cancelled') toast('Abgebrochen, es wurde nichts gesichert');
  };

  return (
    <DataContext.Provider value={ctx}>
      <header class="top">
        <Logo />
        <span class="top-date">
          {ctx.data.profiles.length > 1 && <strong>{ctx.ev.profile.name}</strong>}
          <span class="num-tab">{WEEKDAYS_SHORT[weekday(ctx.ev.today)]} {deDate(ctx.ev.today)}</span>
          <small>{kw(ctx.ev.today)}</small>
        </span>
      </header>
      <main class={`main main-${tab}`} key={tab}>
        {update && !sheetOpen && (
          <div class="banner" role="status">
            <span>Neue Version verfügbar<small>Deine Daten bleiben erhalten.</small></span>
            <button type="button" class="btn primary small" onClick={applyUpdate}>Aktualisieren</button>
          </div>
        )}
        {tab === 'zeit' && !update && dueOnOpen && backupDue(ctx.data, openedAt) && (
          <div class="banner backup" role="status">
            <span>Sicherung fällig<small>{meta.lastBackupAt ? `Letzte Sicherung: ${deDate(dateOf(meta.lastBackupAt))}` : 'Es gibt noch keine Sicherung.'}</small></span>
            <button type="button" class="btn small" onClick={() => run(() => store.saveMeta({ backupSnoozedUntil: snoozeUntil(Date.now()) }))}>Später</button>
            <button type="button" class="btn primary small" disabled={sharing} onClick={backupNow}>Jetzt sichern</button>
          </div>
        )}
        {tab === 'zeit' && <Erfassung />}
        {tab === 'kalender' && <Kalender />}
        {tab === 'uebersicht' && <Uebersicht />}
        {tab === 'nachweis' && <Nachweis onSettings={() => setTab('einstellungen')} />}
        {tab === 'einstellungen' && <Einstellungen onInstallHelp={() => setHelp(true)} />}
      </main>
      <nav class="nav" aria-label="Hauptnavigation">
        {TABS.map(([id, label, icon]) => (
          <button type="button" key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <Icon name={icon} size={26} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {showHint && (
        <InstallSheet
          onClose={() => {
            setHelp(false);
            if (!meta.installHintSeen) void run(() => store.saveMeta({ installHintSeen: true }));
          }}
        />
      )}
      {ready && <ShareSheet ready={ready} onClose={() => setReady(null)} />}
      <Asker />
      <Toaster />
    </DataContext.Provider>
  );
}

function InstallSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Zuerst zum Home-Bildschirm" onClose={onClose} footer={<button type="button" class="btn primary" onClick={onClose}>Verstanden</button>}>
      <p>Lege DTime auf den Home-Bildschirm und öffne die App dann nur noch von dort. Safari und die App auf dem Home-Bildschirm können getrennte Daten haben.</p>
      <ol class="steps">
        <li><span>Tippe in Safari auf <strong>Teilen</strong> <Icon name="share" size={20} />. Je nach iOS-Version steckt es hinter den drei Punkten.</span></li>
        <li><span>Wähle <strong>Zum Home-Bildschirm</strong>. Ist ein Schalter „Als Web-App öffnen“ zu sehen, lass ihn an.</span></li>
        <li><span>Tippe auf <strong>Hinzufügen</strong> und öffne DTime über das neue Symbol.</span></li>
      </ol>
    </Sheet>
  );
}
