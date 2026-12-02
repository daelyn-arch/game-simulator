import { useState } from 'react';
import { client, useClient } from '../net/store';

export function Lobby() {
  const status = useClient((s) => s.status);
  const fromUrl = new URLSearchParams(location.search).get('room') ?? '';
  const [nickname, setNickname] = useState(client.savedNickname);
  const [code, setCode] = useState(fromUrl);
  const busy = status === 'connecting';
  const nick = nickname.trim();

  return (
    <div className="lobby">
      <div className="lobby-card">
        <h1>Tabletop</h1>
        <p className="muted">A shared table for you and your friends. Load a game box, move the pieces and play.</p>
        <label>
          Your name
          <input
            data-testid="nickname"
            value={nickname}
            maxLength={24}
            autoFocus
            onChange={(e) => setNickname(e.target.value)}
            placeholder="e.g. Sam"
          />
        </label>
        <div className="lobby-actions">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (nick && code.trim()) client.join(code, nick);
            }}
          >
            <label>
              Room code
              <input
                data-testid="room-code"
                value={code}
                maxLength={6}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="ABC123"
              />
            </label>
            <button data-testid="join" disabled={!nick || code.trim().length !== 6 || busy}>
              Join room
            </button>
          </form>
          <div className="or">or</div>
          <button data-testid="create" className="primary" disabled={!nick || busy} onClick={() => client.create(nick)}>
            Create a new room
          </button>
        </div>
        <div className="or">or</div>
        <button data-testid="local" onClick={() => client.startLocal()}>
          Try it on this device (no server, pass-and-play)
        </button>
        {busy ? <p className="muted">Connecting…</p> : null}
      </div>
    </div>
  );
}
