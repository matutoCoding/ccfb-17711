import { useEffect, useState } from 'react';
import type { ToastMessage } from '../core/toast';

export function Toaster() {
  const [items, setItems] = useState<ToastMessage[]>([]);

  useEffect(() => {
    let id = 1;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<Omit<ToastMessage, 'id'>>).detail;
      const item = { ...detail, id: id++ };
      setItems((prev) => [...prev, item]);
      window.setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== item.id)), 4200);
    };
    window.addEventListener('hydro-toast', handler);
    return () => window.removeEventListener('hydro-toast', handler);
  }, []);

  return (
    <div className="toast-stack">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <b>{t.title}</b>
          {t.description && <p>{t.description}</p>}
        </div>
      ))}
    </div>
  );
}
