import { useEffect, useRef, useState } from 'react';
import type { TableView } from '@tabletop/shared';
import { client, useClient } from '../net/store';

export function SidePanel({ view, onFit }: { view: TableView; onFit: () => void }) {
  const code = useClient((s) => s.code);
  const status = useClient((s) => s.status);
  const players = useClient((s) => s.players);
  const me = useClient((s) => s.players.find((p) => p.id === s.playerId));
  const boxInput = useRef<HTMLInputElement>(null);
  const saveInput = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view.log.length]);

  const inviteLink = `${location.origin}${location.pathname}?room=${code}`;
  const holder = (seat: string) => players.find((p) => p.seat === seat);
  const spectators = players.filter((p) => !p.seat && p.connected);

  return (
    <aside className="side-panel">
      <section>
        <div className="room-row">
          <div>
            <div className="muted small">Room code</div>
            <div className="room-code" data-testid="room-code-display">{code}</div>
          </div>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(inviteLink).then(
                () => client.toast('Invite link copied'),
                () => client.toast(inviteLink),
              );
            }}
          >
            Copy invite link
          </button>
        </div>
        {status !== 'open' ? <div className="warn small">Reconnecting…</div> : null}
        {view.boxName ? <div className="muted small">Box: {view.boxName}</div> : null}
      </section>

      {view.seats.length ? (
        <section>
          <h3>Seats</h3>
          <ul className="seats">
            {view.seats.map((s) => {
              const p = holder(s.id);
              const mine = me?.seat === s.id;
              return (
                <li key={s.id} className={mine ? 'mine' : undefined}>
                  <span className="dot" style={{ background: s.color }} />
                  <span className="seat-name">{s.name}</span>
                  <span className="seat-player">
                    {p ? (
                      <>
                        {p.nickname}
                        {p.host ? ' ★' : ''}
                        {!p.connected ? <span className="muted"> (away)</span> : null}
                      </>
                    ) : (
                      <span className="muted">empty</span>
                    )}
                  </span>
                  <span className="muted small" title="Cards in hand">🂠 {view.handCounts[s.id] ?? 0}</span>
                  {mine ? (
                    <button className="small-btn" onClick={() => client.send({ t: 'seat', seat: null })}>
                      Leave
                    </button>
                  ) : !p || !p.connected ? (
                    <button className="small-btn" data-testid={`sit-${s.id}`} onClick={() => client.send({ t: 'seat', seat: s.id })}>
                      Sit
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {spectators.length ? (
            <div className="muted small">Watching: {spectators.map((p) => p.nickname + (p.host ? ' ★' : '')).join(', ')}</div>
          ) : null}
        </section>
      ) : null}

      <section className="buttons">
        {me?.host ? (
          <>
            <button data-testid="load-demo" onClick={() => client.send({ t: 'loadDemo' })}>
              Load demo box
            </button>
            <button onClick={() => boxInput.current?.click()}>Import box (.zip)…</button>
            <button onClick={() => saveInput.current?.click()}>Load saved game…</button>
            <input
              ref={boxInput}
              type="file"
              accept=".zip,application/zip"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && (!Object.keys(view.objects).length || confirm('Replace the current table with this box?'))) client.uploadBox(f);
                e.target.value = '';
              }}
            />
            <input
              ref={saveInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && confirm('Replace the current table with this save?')) client.loadSave(f);
                e.target.value = '';
              }}
            />
          </>
        ) : null}
        <a className="button" href={client.saveUrl()} download>
          Download save
        </a>
        <button onClick={() => client.send({ t: 'undo' })} title="Ctrl+Z">
          Undo
        </button>
        <button onClick={onFit} title="0">
          Fit view
        </button>
        <button onClick={() => setShowHelp((v) => !v)}>{showHelp ? 'Hide controls' : 'Controls'}</button>
        <button onClick={() => client.leave()}>Leave room</button>
      </section>

      {showHelp ? (
        <section className="help small">
          <ul>
            <li><b>Drag</b> pieces to move · drag empty table to pan · <b>wheel</b> to zoom</li>
            <li><b>Shift+drag</b> to box-select · <b>Shift+click</b> to add to selection</li>
            <li><b>Right-click</b> anything for options</li>
            <li><b>F</b> flip · <b>Q/E</b> rotate · <b>R</b> roll · <b>S</b> shuffle · <b>D</b> draw</li>
            <li><b>H</b> to hand · <b>G</b> gather cards · <b>L</b> lock · <b>Del</b> delete</li>
            <li><b>Hold Z</b> to preview · <b>P</b> ping · <b>0</b> fit view · <b>Ctrl+Z</b> undo</li>
            <li>Drag hand cards onto the table (hold <b>Alt</b> for face down)</li>
          </ul>
        </section>
      ) : null}

      <section className="log-section">
        <h3>Log</h3>
        <div className="log" ref={logRef} data-testid="log">
          {view.log.map((l) => (
            <div key={l.seq} className="log-line">
              <span className="muted small">{new Date(l.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> {l.text}
            </div>
          ))}
        </div>
      </section>
    </aside>
  );
}
