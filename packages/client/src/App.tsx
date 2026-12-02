import { useClient } from './net/store';
import { Lobby } from './ui/Lobby';
import { Game } from './ui/Game';
import { Toasts } from './ui/Toasts';

export function App() {
  const inRoom = useClient((s) => s.view !== null && s.code !== null);
  return (
    <>
      {inRoom ? <Game /> : <Lobby />}
      <Toasts />
    </>
  );
}
