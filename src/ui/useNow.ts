import { useEffect, useState } from 'react';

/**
 * The time now, updated at the start of every minute, so the event status turns green at 3:00
 * without a reload (round 9). One timer per screen that uses it.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const d = new Date();
      setNow(d);
      timer = setTimeout(tick, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    timer = setTimeout(tick, 60_000 - (new Date().getSeconds() * 1000 + new Date().getMilliseconds()) + 50);
    return () => clearTimeout(timer);
  }, []);
  return now;
}
