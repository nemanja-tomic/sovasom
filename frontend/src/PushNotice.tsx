import { useEffect, useRef, useState } from 'react';

export function PushNotice() {
  const seen = useRef(new Set<string>());
  const [notice, setNotice] = useState<{ title: string; url: string }>();
  useEffect(() => {
    function receive(event: MessageEvent) {
      const data = event.data;
      if (
        data?.type !== 'office-push' ||
        typeof data.tag !== 'string' ||
        typeof data.title !== 'string' ||
        typeof data.run_id !== 'string' ||
        seen.current.has(data.tag)
      )
        return;
      seen.current.add(data.tag);
      setNotice({
        title: data.title,
        url: `/?run=${encodeURIComponent(data.run_id)}`,
      });
    }
    navigator.serviceWorker?.addEventListener('message', receive);
    return () =>
      navigator.serviceWorker?.removeEventListener('message', receive);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return notice ? (
    <p role="status">
      <a href={notice.url}>{notice.title}</a>
    </p>
  ) : null;
}
