import { useEffect, useRef, useState } from 'react';
import { googleClientId, googleRequest } from '../google-api';
import type { GoogleButtonProps } from '../google-api';
import { loadGoogleIdentity } from '../google-identity';

export default function GoogleButton(props: GoogleButtonProps) {
  const host = useRef<HTMLDivElement>(null);
  const callbacks = useRef(props);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const { token } = props;

  useEffect(() => { callbacks.current = props; }, [props]);

  useEffect(() => {
    const id = googleClientId;
    const element = host.current;
    if (!id || !element) return;
    const controller = new AbortController();
    function fail(reason: unknown) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Ошибка входа Google.');
    }
    void (async () => {
      const { nonce } = await googleRequest('/challenge', token, undefined, controller.signal);
      if (typeof nonce !== 'string') throw new Error('Сервер не вернул одноразовый код.');
      const google = await loadGoogleIdentity();
      if (controller.signal.aborted) return;
      google.initialize({ client_id: id, nonce, callback: ({ credential }) => {
        if (controller.signal.aborted) return;
        element.replaceChildren();
        void (async () => {
          const { password, onToken, onLinked } = callbacks.current;
          const result = await googleRequest('', token, { id_token: credential, nonce, password }, controller.signal);
          if (controller.signal.aborted) return;
          if (token) onLinked?.();
          else if (typeof result.access_token === 'string') await onToken?.(result.access_token);
        })().catch(fail);
      }});
      google.renderButton(element, { type: 'standard', size: 'large', theme: 'outline', text: 'continue_with' });
    })().catch(fail);
    const timer = window.setTimeout(() => setAttempt((value) => value + 1), 4 * 60 * 1000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      element.replaceChildren();
    };
  }, [token, attempt]);

  if (!googleClientId) return null;
  return (
    <div>
      <div ref={host} />
      {error && <div role="alert">{error} <button onClick={() => {
        setError('');
        setAttempt((value) => value + 1);
      }}>Повторить</button></div>}
    </div>
  );
}
