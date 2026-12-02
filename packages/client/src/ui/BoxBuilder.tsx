import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { strToU8, zipSync } from 'fflate';
import { buildBox, EXAMPLES, SHEETS, sheetForFilename, templateFiles, type SheetName } from '@tabletop/shared';
import { client, downloadBlob, zipBox } from '../net/store';

const KEY = 'tabletop.builder';

interface Draft {
  name: string;
  sheets: Partial<Record<SheetName, string>>;
}

function loadDraft(): Draft {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '');
    if (d && typeof d === 'object' && d.sheets) return d;
  } catch {
    /* no draft yet */
  }
  return { name: 'My game', sheets: {} };
}

function saveDraft(d: Draft) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* storage full or blocked */
  }
}

/**
 * Build a game box from spreadsheets. Paste each tab from Google Sheets/Excel
 * (or upload exported .csv files) and get a table with placeholder art.
 */
export function BoxBuilder({ onClose, onLoaded }: { onClose: () => void; onLoaded?: () => void }) {
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [open, setOpen] = useState<SheetName | null>('seats');
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => saveDraft(draft), [draft]);

  const setSheet = (name: SheetName, text: string) => setDraft((d) => ({ ...d, sheets: { ...d.sheets, [name]: text } }));
  const rowsIn = (name: SheetName) => {
    const lines = (draft.sheets[name] ?? '').split('\n').filter((l) => l.trim()).length;
    return Math.max(0, lines - 1);
  };

  const build = () => {
    const r = buildBox(draft.name, draft.sheets);
    if (!r.ok) {
      setErrors(r.errors);
      setWarnings([]);
      return null;
    }
    setErrors([]);
    setWarnings(r.box.warnings);
    return r.box;
  };

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    const unknown: string[] = [];
    const next = { ...draft.sheets };
    for (const f of Array.from(files)) {
      const sheet = sheetForFilename(f.name);
      if (sheet) next[sheet] = await f.text();
      else unknown.push(f.name);
    }
    setDraft((d) => ({ ...d, sheets: next }));
    if (unknown.length) client.toast(`Couldn't tell which sheet these are: ${unknown.join(', ')}. End the file name with the sheet name, e.g. "pieces.csv".`, 'error');
  };

  // Portal: the side panel is a transformed drawer on phones, which would trap a fixed-position modal.
  return createPortal(
    <div className="modal-backdrop">
      <div className="modal builder" role="dialog" aria-label="Box Builder">
        <div className="builder-head">
          <h3>Box Builder</h3>
          <button aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="muted small">
          Fill in a sheet for each kind of thing in your game. Paste rows straight from Google Sheets or Excel (headers in the first row), or
          upload .csv files named after the sheet. Placeholder art is generated for tiles, pieces and card backs.
        </p>
        <label className="builder-name">
          Box name
          <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
        </label>
        <div className="builder-tools">
          <label className="button">
            Upload .csv files
            <input type="file" accept=".csv,.tsv,.txt,text/csv" multiple hidden onChange={(e) => onFiles(e.target.files).then(() => (e.target.value = ''))} />
          </label>
          <button
            onClick={() => {
              const files = templateFiles();
              downloadBlob(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))), 'box-templates.zip', 'application/zip');
            }}
          >
            Download templates
          </button>
          <button
            onClick={() => {
              if (confirm('Replace every sheet with the example rows?')) setDraft({ name: 'Example', sheets: { ...EXAMPLES } });
            }}
          >
            Fill all with examples
          </button>
        </div>

        <div className="sheets">
          {SHEETS.map((s) => (
            <div key={s.name} className={`sheet${open === s.name ? ' open' : ''}`}>
              <button className="sheet-head" onClick={() => setOpen(open === s.name ? null : s.name)}>
                <span>{s.title}</span>
                <span className="muted small">{rowsIn(s.name) ? `${rowsIn(s.name)} rows` : 'empty'}</span>
              </button>
              {open === s.name ? (
                <div className="sheet-body">
                  <p className="muted small">{s.help}</p>
                  <ul className="columns small">
                    {s.columns.map((c) => (
                      <li key={c.key}>
                        <code>{c.key}</code>
                        {c.required ? <b> *</b> : null} <span className="muted">{c.help}</span>
                      </li>
                    ))}
                  </ul>
                  <textarea
                    data-testid={`sheet-${s.name}`}
                    spellCheck={false}
                    rows={8}
                    placeholder={EXAMPLES[s.name]}
                    value={draft.sheets[s.name] ?? ''}
                    onChange={(e) => setSheet(s.name, e.target.value)}
                  />
                  <div className="row-buttons">
                    <button className="small-btn" onClick={() => setSheet(s.name, EXAMPLES[s.name])}>
                      Use example
                    </button>
                    <button className="small-btn" onClick={() => setSheet(s.name, (EXAMPLES[s.name].split('\n')[0] ?? '') + '\n')}>
                      Headers only
                    </button>
                    <button className="small-btn" onClick={() => setSheet(s.name, '')}>
                      Clear
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>

        {errors.length ? (
          <div className="builder-errors" role="alert">
            <b>Fix these first:</b>
            <ul>
              {errors.slice(0, 20).map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
            {errors.length > 20 ? <div>…and {errors.length - 20} more</div> : null}
          </div>
        ) : null}
        {warnings.length ? (
          <div className="builder-warnings">
            <ul>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="builder-actions">
          <button
            onClick={() => {
              const box = build();
              if (box) downloadBlob(zipBox(box), `${draft.name.replace(/[^\w-]+/g, '-') || 'box'}.zip`, 'application/zip');
            }}
          >
            Download box (.zip)
          </button>
          <button
            className="primary"
            data-testid="build-load"
            onClick={() => {
              const box = build();
              if (!box) return;
              if (!Object.keys(client.state.view?.objects ?? {}).length || confirm('Replace the current table with this box?')) {
                client.loadBuilt(box);
                onClose();
                onLoaded?.();
              }
            }}
          >
            Build &amp; load table
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
