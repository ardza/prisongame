/** Save slots. One autosave (written when you bed down for the night, at chapter breaks and each morning)
 *  plus three manual slots. Everything lives in localStorage so the Electron build and the browser behave the same. */
export type SlotId = 'auto' | 'slot1' | 'slot2' | 'slot3';
export const SLOTS: SlotId[] = ['auto', 'slot1', 'slot2', 'slot3'];
export interface SaveMeta { slot: SlotId; name: string; day: number; time: number; chapter: number; label: string; savedAt: number }
interface Entry { meta: SaveMeta; data: any }

const KEY = 'greywater_saves';
const LEGACY = 'greywater_save';

function all(): Partial<Record<SlotId, Entry>> {
  let o: Partial<Record<SlotId, Entry>> = {};
  try { o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { o = {}; }
  // one-time migration of the old single-slot save into the autosave slot
  const old = localStorage.getItem(LEGACY);
  if (old) {
    try { const d = JSON.parse(old); if (!o.auto) o.auto = { meta: metaFor('auto', d, 'Autosave'), data: d }; } catch { /* corrupt legacy save — drop it */ }
    localStorage.removeItem(LEGACY);
    localStorage.setItem(KEY, JSON.stringify(o));
  }
  return o;
}

function metaFor(slot: SlotId, d: any, label: string): SaveMeta {
  return { slot, name: d?.profile?.name || 'Inmate', day: d?.day || 1, time: d?.time || 0, chapter: d?.flags?.ch || 1, label, savedAt: Date.now() };
}

export function writeSave(slot: SlotId, data: any, label = slot === 'auto' ? 'Autosave' : 'Manual save'): boolean {
  const o = all();
  o[slot] = { meta: metaFor(slot, data, label), data };
  try { localStorage.setItem(KEY, JSON.stringify(o)); return true; } catch { return false; }
}
export function readSave(slot: SlotId): any | null { return all()[slot]?.data ?? null; }
export function listSaves(): (SaveMeta | null)[] { const o = all(); return SLOTS.map((s) => o[s]?.meta ?? null); }
export function latestSave(): SaveMeta | null {
  return listSaves().filter(Boolean).sort((a, b) => b!.savedAt - a!.savedAt)[0] ?? null;
}
export function hasSaves(): boolean { return !!latestSave(); }
export function deleteSave(slot: SlotId) { const o = all(); delete o[slot]; localStorage.setItem(KEY, JSON.stringify(o)); }
export function deleteAllSaves() { localStorage.removeItem(KEY); localStorage.removeItem(LEGACY); }

export const slotName = (s: SlotId) => (s === 'auto' ? 'Autosave' : `Slot ${s.slice(4)}`);
const CH = ['', 'One', 'Two', 'Three', 'Four', 'Five'];
export function describe(m: SaveMeta): string {
  const t = Math.floor(m.time % 1440), hh = Math.floor(t / 60), mm = t % 60;
  const ago = new Date(m.savedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `${m.name} · Day ${m.day}, ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · Ch. ${CH[m.chapter] || m.chapter} · ${m.label} · ${ago}`;
}

/** shared slot picker for the pause menu (save/load) and the main menu (load). Pad-friendly: plain buttons. */
export function slotPicker(host: HTMLElement, mode: 'save' | 'load', onPick: (slot: SlotId) => void, onBack: () => void, confirm: (msg: string, yes: string) => Promise<boolean>) {
  const wrap = document.createElement('div'); wrap.className = 'modal-back';
  const p = document.createElement('div'); p.className = 'panel saves'; p.style.minWidth = '520px';
  p.innerHTML = `<h2>${mode === 'save' ? 'Save Game' : 'Load Game'}</h2>`;
  const metas = listSaves();
  SLOTS.forEach((s, i) => {
    if (mode === 'save' && s === 'auto') return; // the autosave is written by the game, not by hand
    const m = metas[i];
    const b = document.createElement('button'); b.className = 'btn slot';
    b.innerHTML = `<b>${slotName(s)}</b><small>${m ? describe(m) : 'Empty'}</small>`;
    b.disabled = mode === 'load' && !m;
    b.onclick = async () => {
      if (mode === 'save' && m && !(await confirm(`Overwrite ${slotName(s)}?<br><small>${describe(m)}</small>`, 'Overwrite'))) return;
      if (mode === 'load' && !(await confirm(`Load ${slotName(s)}? Unsaved progress will be lost.`, 'Load'))) return;
      wrap.remove(); onPick(s);
    };
    p.appendChild(b);
  });
  const back = document.createElement('button'); back.className = 'btn'; back.textContent = 'Back'; back.setAttribute('data-pad-default', '');
  back.style.marginTop = '14px'; back.onclick = () => { wrap.remove(); onBack(); };
  p.appendChild(back);
  wrap.appendChild(p); host.appendChild(wrap);
  return wrap;
}
