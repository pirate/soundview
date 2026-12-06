const button = document.getElementById('captions-toggle');
const panel = document.getElementById('captions');
const status = document.getElementById('captions-status');
const transcript = document.getElementById('captions-text');

export function initCaptions(context, input) {
  let session;
  let captureModule;
  button.disabled = false;

  function stop(sessionToStop) {
    if (session !== sessionToStop) return;
    session = undefined;
    if (sessionToStop.node) {
      input.disconnect(sessionToStop.node);
      sessionToStop.node.disconnect();
      sessionToStop.node.port.close();
    }
    sessionToStop.worker?.terminate();
    button.setAttribute('aria-pressed', 'false');
  }

  button.addEventListener('click', () => {
    if (session) {
      stop(session);
      panel.hidden = true;
      return;
    }

    const current = {};
    session = current;
    panel.hidden = false;
    button.setAttribute('aria-pressed', 'true');
    transcript.replaceChildren();
    status.textContent = 'Loading Fluid Speech Pro (~800 MB download)…';

    function fail(error) {
      if (session !== current) return;
      console.error('Live captions:', error);
      stop(current);
      status.textContent = 'Couldn’t start live captions. Press Captions to try again.';
    }

    try {
      current.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      current.worker.onerror = fail;
      current.worker.onmessage = async ({ data }) => {
        if (session !== current) return;
        if (data.type === 'error') {
          fail(new Error(data.message));
        } else if (data.type === 'ready') {
          try {
            captureModule ??= context.audioWorklet.addModule(new URL('./capture.js', import.meta.url))
              .catch(error => { captureModule = undefined; throw error; });
            await captureModule;
            if (session !== current) return;
            current.node = new AudioWorkletNode(context, 'caption-capture', {
              channelCount: 1, channelCountMode: 'explicit',
            });
            current.node.onprocessorerror = fail;
            current.node.port.onmessage = ({ data: audio }) => {
              current.worker.postMessage({ type: 'audio', ...audio }, [audio.pcm.buffer]);
            };
            input.connect(current.node);
            // The worklet outputs silence; connecting keeps it scheduled without mic playback.
            current.node.connect(context.destination);
            status.textContent = 'Listening…';
          } catch (error) {
            fail(error);
          }
        } else if (data.type === 'caption') {
          status.textContent = '';
          const line = document.createElement('div');
          line.textContent = data.text;
          transcript.append(line);
          while (transcript.childElementCount > 6) transcript.firstElementChild.remove();
          transcript.scrollTop = transcript.scrollHeight;
        }
      };
      current.worker.postMessage({ type: 'load' });
    } catch (error) {
      fail(error);
    }
  });
}
