import { startFastCaptions } from './fast-caption.js';
import { latestAudioQueue } from './pcm.js';
import { setCaptionIsolation } from './isolation.js';

const button = document.getElementById('captions-toggle');
const status = document.getElementById('captions-status');
const transcript = document.getElementById('captions-text');
const preferenceKey = 'soundview.captions';

function savePreference(enabled) {
  try {
    localStorage.setItem(preferenceKey, enabled ? 'on' : 'off');
  } catch {}
}

function captionsPreferred() {
  try {
    return localStorage.getItem(preferenceKey) === 'on';
  } catch {
    return false;
  }
}

export function initCaptions(context, input, { onActive, onWords }) {
  let session;
  let captureModule;
  button.disabled = false;

  function showStatus(text = '') {
    status.textContent = text;
    status.hidden = !text;
  }

  function stop(sessionToStop) {
    if (session !== sessionToStop) return;
    session = undefined;
    if (sessionToStop.node) {
      input.disconnect(sessionToStop.node);
      sessionToStop.node.disconnect();
      sessionToStop.node.port.close();
    }
    sessionToStop.abort.abort();
    sessionToStop.worker?.terminate();
    sessionToStop.audioQueue = undefined;
    button.setAttribute('aria-pressed', 'false');
    onActive(false);
    transcript.replaceChildren();
    showStatus();
  }

  function start() {
    const current = { abort: new AbortController(), active: false };
    session = current;
    button.setAttribute('aria-pressed', 'true');
    showStatus('Loading speech model…');

    function capture() {
      captureModule ??= context.audioWorklet
        .addModule(new URL('./capture.js', import.meta.url))
        .catch((error) => {
          captureModule = undefined;
          throw error;
        });
      return captureModule;
    }

    function activate() {
      showStatus();
      if (!current.active) onActive(true);
      current.active = true;
    }

    function fail(error) {
      if (session !== current) return;
      console.error('Live captions:', error);
      if (current.fast) {
        current.worker?.terminate();
        return;
      }
      stop(current);
      showStatus('Couldn’t start captions. Tap Captions to retry.');
    }

    function startFluid() {
      if (session !== current) return;
      try {
        current.worker = new Worker(new URL('./worker.js', import.meta.url), {
          type: 'module',
        });
        current.worker.onerror = fail;
        current.worker.onmessage = async ({ data }) => {
          if (session !== current) return;
          if (data.type === 'error') {
            fail(new Error(data.message));
          } else if (data.type === 'download') {
            if (!current.active)
              showStatus('Downloading speech model (~800 MB)…');
          } else if (data.type === 'ready') {
            showStatus();
            try {
              await capture();
              if (session !== current) return;
              current.node = new AudioWorkletNode(context, 'caption-capture', {
                channelCount: 1,
                channelCountMode: 'explicit',
              });
              current.node.onprocessorerror = fail;
              current.audioQueue = latestAudioQueue((audio) => {
                current.worker.postMessage({ type: 'audio', ...audio }, [
                  audio.pcm.buffer,
                ]);
              });
              current.node.port.onmessage = ({ data: audio }) => {
                if (session === current) current.audioQueue.push(audio);
              };
              input.connect(current.node);
              // The worklet outputs silence; connecting keeps it scheduled without mic playback.
              current.node.connect(context.destination);
              activate();
            } catch (error) {
              fail(error);
            }
          } else if (data.type === 'audio-done') {
            current.audioQueue?.done();
          } else if (data.type === 'caption') {
            onWords(data.words, undefined, Boolean(current.fast));
            const line = document.createElement('div');
            line.textContent = data.words.map((word) => word.text).join(' ');
            transcript.append(line);
            while (transcript.childElementCount > 6)
              transcript.firstElementChild.remove();
          }
        };
        current.worker.postMessage({ type: 'load' });
      } catch (error) {
        fail(error);
      }
    }

    // The streaming model can run on the first visit without isolated WASM.
    // Keep slower single-threaded Fluid inference off that path unless needed
    // as a fallback; it can otherwise contend with real-time captions.
    if (!/^en(?:-|$)/i.test(navigator.language))
      return startFluid();
    startFastCaptions(context, input, {
      capture,
      signal: current.abort.signal,
      onWords,
      onDownload() {
        if (session === current) showStatus('Downloading speech model…');
      },
      onFailure(error) {
        console.error('Fast captions:', error);
        current.fast = false;
        if (session === current && !current.node) {
          showStatus('Loading speech model…');
          if (!current.worker) startFluid();
        }
      },
    })
      .then(() => {
        if (session !== current) return;
        current.fast = true;
        activate();
        if (crossOriginIsolated) startFluid();
      })
      .catch((error) => {
        if (session !== current) return;
        console.warn('Streaming captions unavailable:', error);
        startFluid();
      });
  }

  button.addEventListener('click', () => {
    savePreference(!session);
    setCaptionIsolation(!session);
    if (session) stop(session);
    else start();
  });
  if (captionsPreferred()) {
    setCaptionIsolation(true);
    start();
  }
}
