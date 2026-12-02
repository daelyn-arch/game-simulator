import type { CardDef } from '@tabletop/shared';
import { client } from '../net/store';

/** HTML rendering of a card front (used in the hand tray, previews and peeks). */
export function CardFace({ def, width = 100, faceDown = false, back }: { def?: CardDef; width?: number; faceDown?: boolean; back?: string }) {
  const height = width * 1.4;
  const style = { width, height, fontSize: Math.max(9, width * 0.1) };
  if (faceDown || !def) {
    const url = client.assetUrl(back ?? def?.back);
    return (
      <div className="card-face back" style={style}>
        {url ? <img src={url} alt="Card back" draggable={false} /> : null}
      </div>
    );
  }
  const front = client.assetUrl(def.front);
  if (front) {
    return (
      <div className="card-face" style={style} title={def.name}>
        <img src={front} alt={def.name ?? 'Card'} draggable={false} />
      </div>
    );
  }
  return (
    <div className="card-face text" style={{ ...style, background: def.color ?? '#3a3f4b' }}>
      <div className="card-name">{def.name}</div>
      {def.text ? <div className="card-text">{def.text}</div> : null}
    </div>
  );
}
