import { client, LOCAL_ONLY, useClient } from './net/store';
import { Lobby } from './ui/Lobby';
import { Game } from './ui/Game';
import { Toasts } from './ui/Toasts';

if (LOCAL_ONLY || new URLSearchParams(location.search).has('local')) client.startLocal();

export function App() {
  const inRoom = useClient((s) => s.view !== null && s.code !== null);
  return (
    <>
      {inRoom ? <Game /> : <Lobby />}
      <Toasts />
    </>
  );
}
