import { sitePath } from '../lib/urls';
import { Component, Suspense, lazy, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { ViewAction, ViewCommand } from './FieldScene';
import { fieldDefaults } from '../lib/surface';

const FieldScene = lazy(() => import('./FieldScene'));

const settings = [
  { key: 'amplitude', label: 'Amplitude', min: 0, max: 1.5, step: 0.05 },
  { key: 'frequency', label: 'Spatial frequency', min: 0.7, max: 4, step: 0.1 },
  { key: 'separation', label: 'Source spacing', min: 0, max: 7, step: 0.1 },
] as const;

const keyActions: Record<string, ViewAction | undefined> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  '+': 'in', '=': 'in', '-': 'out', '0': 'reset',
};

class SceneBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function FieldIsland({ mode }: { mode: 'hero' | 'lab' }) {
  const lab = mode === 'lab';
  const id = useId();
  const frame = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const [params, setParams] = useState(fieldDefaults);
  const [enabled, setEnabled] = useState(lab);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [intersecting, setIntersecting] = useState(false);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [motionOverride, setMotionOverride] = useState<boolean>();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [command, setCommand] = useState<ViewCommand>({ action: 'reset', sequence: 0 });
  const [phaseReset, setPhaseReset] = useState(0);
  const [full, setFull] = useState<'native' | 'expanded'>();
  const playing = motionOverride ?? !reducedMotion;
  const active = intersecting && visible;

  const onFailure = useCallback(() => { setFailed(true); setReady(false); }, []);
  const onReady = useCallback(() => setReady(true), []);

  useEffect(() => {
    if (!viewport.current) return;
    const observer = new IntersectionObserver(([entry]) => setIntersecting(entry.isIntersecting));
    observer.observe(viewport.current);
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => setReducedMotion(preference.matches);
    const updateVisibility = () => setVisible(!document.hidden);
    updatePreference();
    updateVisibility();
    preference.addEventListener('change', updatePreference);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      observer.disconnect();
      preference.removeEventListener('change', updatePreference);
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (!enabled || !active || loaded || failed) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');
    if (!context) { onFailure(); return; }
    context.getExtension('WEBGL_lose_context')?.loseContext();
    setLoaded(true);
  }, [active, enabled, failed, loaded, onFailure]);

  useEffect(() => {
    const trackFullscreen = () => setFull(document.fullscreenElement === frame.current ? 'native' : undefined);
    document.addEventListener('fullscreenchange', trackFullscreen);
    return () => document.removeEventListener('fullscreenchange', trackFullscreen);
  }, []);

  useEffect(() => {
    if (full !== 'expanded') return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; };
  }, [full]);

  function changeView(action: ViewAction) {
    setCommand(({ sequence }) => ({ action, sequence: sequence + 1 }));
  }

  function reset() {
    setParams(fieldDefaults);
    setMotionOverride(undefined);
    setPhaseReset((value) => value + 1);
    changeView('reset');
  }

  async function toggleFullscreen() {
    if (full === 'native') {
      await document.exitFullscreen();
    } else if (full === 'expanded') {
      setFull(undefined);
    } else {
      try {
        if (!frame.current?.requestFullscreen) throw new Error('Fullscreen unavailable');
        await frame.current.requestFullscreen();
      } catch {
        setFull('expanded');
      }
    }
  }

  function handleFullscreenKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (full !== 'expanded') return;
    if (event.key === 'Escape') {
      setFull(undefined);
      fullscreenButton.current?.focus();
    }
    if (event.key !== 'Tab') return;
    const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]')];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  function handleViewKeys(event: KeyboardEvent<HTMLDivElement>) {
    const action = keyActions[event.key];
    if (!ready || !action || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    changeView(action);
  }

  const status = failed ? 'Still view' : !enabled ? 'Preview' : !ready ? 'Loading' : playing ? 'Live model' : 'Paused';

  return (
    <div ref={frame} className={`field-frame field-${mode}${full === 'expanded' ? ' is-expanded' : ''}`}
      role={full === 'expanded' ? 'dialog' : undefined}
      aria-modal={full === 'expanded' ? true : undefined}
      aria-label={full === 'expanded' ? 'Wave Interference fullscreen' : undefined}
      onKeyDown={handleFullscreenKeys}
    >
      <div className="field-bar">
        <span className="field-label"><span className="field-glyph" aria-hidden="true">✳</span> Wave Interference</span>
        <span className="field-status" aria-live="polite"><span className="dot"></span>{status}</span>
      </div>
      <div className="field-body">
        <div ref={viewport} className="field-viewport" tabIndex={ready ? 0 : undefined}
          role="group" aria-label="Wave interference viewport" aria-describedby={`${id}-hint`}
          onKeyDown={handleViewKeys}>
          <img className={`field-poster${ready ? ' is-covered' : ''}`} src={sitePath('/media/interference.svg')}
            width={900} height={650} alt="Two wave sources ripple across a green wireframe surface." />
          {loaded && !failed && (
            <div className="field-canvas" aria-hidden="true">
              <SceneBoundary onFailure={onFailure}>
                <Suspense fallback={null}>
                  <FieldScene params={params} active={active} running={playing} command={command} reset={phaseReset}
                    onFailure={onFailure} onReady={onReady} />
                </Suspense>
              </SceneBoundary>
            </div>
          )}
          <span className="field-axis" aria-hidden="true">↗ Z <span>↘ X</span></span>
        </div>
        {lab && (
          <aside className="field-controls" aria-label="Model controls">
            <h2>Parameters</h2>
            <fieldset disabled={!ready}>
              <legend className="sr-only">Wave parameters</legend>
              {settings.map(({ key, label, min, max, step }) => (
                <div className="field-setting" key={key}>
                  <label htmlFor={`${id}-${key}`}>{label}</label>
                  <output htmlFor={`${id}-${key}`}>{params[key].toFixed(2)}</output>
                  <input id={`${id}-${key}`} type="range" min={min} max={max} step={step} value={params[key]}
                    onChange={(event) => {
                      const value = event.currentTarget.valueAsNumber;
                      setParams((current) => ({ ...current, [key]: value }));
                    }} />
                </div>
              ))}
            </fieldset>
            <div className="field-buttons">
              <button type="button" disabled={!ready} onClick={() => setMotionOverride(!playing)}>{playing ? 'Pause' : 'Play'}</button>
              <button type="button" disabled={!ready} onClick={reset}>Reset</button>
              <button type="button" disabled={!ready} onClick={() => changeView('out')} aria-label="Zoom out">−</button>
              <button type="button" disabled={!ready} onClick={() => changeView('in')} aria-label="Zoom in">+</button>
            </div>
            <button className="field-fullscreen" type="button" ref={fullscreenButton} onClick={() => void toggleFullscreen()}>
              {full ? 'Exit fullscreen' : 'Fullscreen'} <span aria-hidden="true">⛶</span>
            </button>
          </aside>
        )}
      </div>
      <div className="field-caption">
        <p id={`${id}-hint`}>{failed ? 'WebGL is unavailable. Showing a still of the default field.' : ready ? 'Drag to orbit · Arrow keys to turn · + / − to zoom' : 'Two sources · One sampled surface'}</p>
        {!lab && (enabled
          ? <button type="button" disabled={!ready} onClick={() => setMotionOverride(!playing)}>{playing ? 'Pause' : 'Play'}</button>
          : <button type="button" onClick={() => setEnabled(true)}>Run live model <span aria-hidden="true">↗</span></button>)}
      </div>
    </div>
  );
}
