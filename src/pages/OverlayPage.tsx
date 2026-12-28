import { useEffect, useMemo, useRef, useState } from 'react';
import { useUnits } from '../units/units';
import { Crosshair, Pause, Play, RotateCcw, Square, Upload } from 'lucide-react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { api, message } from '../api';
import { OverlayHeader } from './OverlayHeader';
import { OverlaySkeleton } from '../components/skeletons';
import { useReveal } from '../components/ui/Skeleton';
import { useFlight, useLibrary } from '../api/queries';
import { useOverlayExportStore } from '../overlay/exportStore';
import { Button, ErrorBox, EmptyState } from '../components/ui';
import { formatTime } from '../utils/format';
import AlignmentTracks from '../overlay/AlignmentTracks';
import AppearancePanel, { DEFAULT_ROCKET_NAME } from '../overlay/AppearancePanel';
import { drawOverlay, flightHasYaw } from '../overlay/render';
import type { OverlaySettings } from '../types';

const defaultSettings: OverlaySettings = {
  layout: 'card',
  rocketName: '',
  showAltitude: true,
  showVelocity: true,
  showState: true,
  showAcceleration: false,
  showApogee: false,
  showTemperature: false,
  showPressure: false,
  showAttitude: false,
  showRoll: false,
  showPitch: false,
  showYaw: false,
  accent: '#7ee787',
  backgroundTransparency: 12,
  position: 'top-left',
};

export default function OverlayPage() {
  const library = useLibrary();
  const reveal = useReveal(library.isLoading);
  const [flightId, setFlightId] = useState('');
  const flightQuery = useFlight('local', flightId || undefined, true);
  const [videoFile, setVideoFile] = useState<{ name: string; path: string }>();
  const [videoUrl, setVideoUrl] = useState('');
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [launchPoint, setLaunchPoint] = useState(0);
  const [settings, setSettings] = useState(defaultSettings);
  const [playing, setPlaying] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [preparingPreview, setPreparingPreview] = useState(false);
  const videoRequest = useRef(0);
  const exporting = useOverlayExportStore(state => state.exporting);
  const cancelling = useOverlayExportStore(state => state.cancelling);
  const exportProgress = useOverlayExportStore(state => state.percent);
  const exportMessage = useOverlayExportStore(state => state.message);
  const exportTone = useOverlayExportStore(state => state.tone);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef(0);
  const flight = flightQuery.data;
  const { system } = useUnits();
  // The name follows the selected flight's log (ROCKET_NAME), or ASTRONAV NANO without one,
  // until the user types their own. Reset goes back to following the log.
  const [nameEdited, setNameEdited] = useState(false);
  const autoName = (flight?.analysis.logSummary?.ROCKET_NAME?.trim().toUpperCase() || DEFAULT_ROCKET_NAME).slice(0, 28);
  const rocketName = nameEdited ? settings.rocketName : autoName;
  const overlaySettings = useMemo(() => ({ ...settings, rocketName, units: system }), [settings, rocketName, system]);
  // Older logs have no yaw_deg column: the Yaw option is then off and cannot be turned on.
  const hasYaw = useMemo(() => !!flight && flightHasYaw(flight), [flight]);
  useEffect(() => {
    void useOverlayExportStore.getState().sync();
  }, []);
  const chooseVideo = async () => {
    try {
      const selected = await openDialog({
        multiple: false,
        directory: false,
        filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] }],
      });
      if (typeof selected !== 'string') return;
      const request = ++videoRequest.current;
      setVideoFile(undefined);
      setVideoUrl('');
      setVideoTime(0);
      setVideoDuration(0);
      setVideoError('');
      setPlaying(false);
      setPreparingPreview(true);
      // The preview can only load files the backend allowed. A codec the WebView cannot play comes
      // back as an H.264 copy; the export uses the original.
      const previewPath = await api.allowVideoFile(selected);
      if (request !== videoRequest.current) return;
      setVideoFile({ name: selected.split(/[\\/]/).pop() ?? selected, path: selected });
      setVideoUrl(convertFileSrc(previewPath || selected));
    } catch (error) {
      setVideoError(message(error));
    } finally {
      setPreparingPreview(false);
    }
  };
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const syncTime = () => setVideoTime(video.currentTime);
    const syncMetadata = () => {
      setVideoDuration(Number.isFinite(video.duration) ? video.duration : 0);
      syncTime();
    };
    video.addEventListener('timeupdate', syncTime);
    video.addEventListener('loadedmetadata', syncMetadata);
    return () => {
      video.removeEventListener('timeupdate', syncTime);
      video.removeEventListener('loadedmetadata', syncMetadata);
    };
  }, [videoUrl, library.isError]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      setVideoTime(videoRef.current?.currentTime ?? 0);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const paint = () => {
      if (video.readyState >= 2) {
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        const context = canvas.getContext('2d')!;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        if (flight)
          drawOverlay(context, canvas.width, canvas.height, flight, video.currentTime, launchPoint, overlaySettings);
      }
      animationRef.current = requestAnimationFrame(paint);
    };
    animationRef.current = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(animationRef.current);
  }, [flight, launchPoint, overlaySettings, videoUrl, library.isError]);

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play();
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  };
  const reset = () => {
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.pause();
    }
    setVideoTime(0);
    setPlaying(false);
  };
  const seek = (time: number) => {
    if (videoRef.current) videoRef.current.currentTime = time;
    setVideoTime(time);
  };
  const exportVideo = async () => {
    if (!flight || !flightId || !videoFile || exporting) return;
    const store = useOverlayExportStore.getState();
    let destination: string | null;
    try {
      destination = await saveDialog({
        defaultPath: `${videoFile.name.replace(/\.[^.]+$/, '')}-astronav-overlay.mp4`,
        filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
      });
    } catch (error) {
      store.notify(message(error));
      return;
    }
    if (!destination) return;
    // The export renders the same full-resolution flight the preview shows.
    await store.start(videoFile.path, destination, flight, launchPoint, overlaySettings);
  };

  if (library.isLoading)
    return (
      <>
        <OverlayHeader />
        <OverlaySkeleton />
      </>
    );
  if (library.error)
    return (
      <>
        <OverlayHeader />
        <ErrorBox>{message(library.error)}</ErrorBox>
      </>
    );
  const aligning = Boolean(flight && videoDuration);
  return (
    <>
      <OverlayHeader
        exportButton={
          <Button disabled={!videoFile || !flight || exporting} onClick={() => void exportVideo()}>
            {exporting ? 'Rendering MP4…' : 'Export MP4'}
          </Button>
        }
      />
      {exporting && (
        <div className="panel overlay-export-progress">
          <span>{cancelling ? 'Cancelling export…' : 'Rendering MP4'}</span>
          <progress
            {...(exportProgress == null ? {} : { value: exportProgress })}
            max="100"
            aria-label="Export progress"
          />
          <strong>{exportProgress == null ? '…' : `${Math.round(exportProgress)}%`}</strong>
          <Button
            variant="secondary"
            size="small"
            disabled={cancelling}
            onClick={() => void useOverlayExportStore.getState().cancel()}
          >
            <Square size={13} />
            {cancelling ? 'Cancelling…' : 'Cancel export'}
          </Button>
        </div>
      )}
      {exportMessage && (
        <p
          className={`overlay-message overlay-message--${exportTone}`}
          role={exportTone === 'error' ? 'alert' : 'status'}
        >
          {exportMessage}
        </p>
      )}
      {!library.data?.length ? (
        <EmptyState icon={<Upload size={22} />} title="Import a flight first">
          <p>
            Overlay studio uses flights from the local library. Open Flights and import one from the connected flight
            computer.
          </p>
        </EmptyState>
      ) : (
        <div className={reveal}>
          {videoError && <ErrorBox>{videoError}</ErrorBox>}
          <div className="overlay-studio">
            <section className="overlay-preview" aria-label="Preview">
              <video
                ref={videoRef}
                src={videoUrl || undefined}
                muted
                playsInline
                onEnded={() => setPlaying(false)}
                onError={() => {
                  if (videoUrl) {
                    setVideoError(
                      'This video could not be loaded for preview. The file may be unavailable or use a codec this preview does not support; export may still work.',
                    );
                    setPlaying(false);
                  }
                }}
                aria-label="Overlay video preview"
              />
              <canvas ref={canvasRef} className="overlay-preview__canvas" aria-hidden="true" />
              {!videoUrl &&
                (preparingPreview ? (
                  <div className="overlay-preview__empty" role="status">
                    <Upload size={28} />
                    <strong>Preparing preview…</strong>
                    <span>
                      This video uses a codec the preview cannot play directly, so a preview copy is being made. Export
                      uses the original file.
                    </span>
                  </div>
                ) : (
                  <div className="overlay-preview__empty">
                    <Upload size={28} />
                    <strong>No launch video</strong>
                    <span>
                      The telemetry of the flight goes on top of your video. The video stays on this computer.
                    </span>
                    <Button size="small" onClick={() => void chooseVideo()}>
                      Choose launch video
                    </Button>
                  </div>
                ))}
            </section>
            <AppearancePanel
              settings={settings}
              onChange={change => setSettings(value => ({ ...value, ...change }))}
              rocketName={rocketName}
              autoName={autoName}
              nameEdited={nameEdited}
              onNameEdited={setNameEdited}
              hasYaw={hasYaw}
              yawMissing={Boolean(flight) && !hasYaw}
            />
            <section className="panel overlay-timeline" aria-label="Timeline">
              <div className="overlay-timeline__bar">
                <Button
                  size="icon"
                  aria-label={playing ? 'Pause preview' : 'Play preview'}
                  title={playing ? 'Pause preview' : 'Play preview'}
                  disabled={!videoUrl}
                  onClick={togglePlayback}
                >
                  {playing ? <Pause size={17} /> : <Play size={17} />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Restart preview"
                  title="Restart preview"
                  disabled={!videoUrl}
                  onClick={reset}
                >
                  <RotateCcw size={16} />
                </Button>
                <span className="overlay-timeline__time">
                  {formatTime(videoTime * 1000)} / {formatTime(videoDuration * 1000)}
                </span>
                <p>
                  {!aligning
                    ? 'Choose a video and a flight, then line them up here.'
                    : flight!.analysis.firstBoostTimestampMs == null
                      ? 'This log has no boost, so its start counts as the launch. Drag the flight to the launch in the video.'
                      : 'Drag the flight until its launch line is on the launch in the video.'}
                </p>
                <Button
                  variant="secondary"
                  size="small"
                  disabled={!videoUrl}
                  onClick={() => setLaunchPoint(Math.round((videoRef.current?.currentTime ?? 0) * 100) / 100)}
                >
                  <Crosshair size={14} />
                  Use current video time
                </Button>
                <label className="overlay-launch">
                  <span>Launch at</span>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={launchPoint}
                    onChange={event => setLaunchPoint(Math.max(0, Number(event.target.value)))}
                  />
                  <span>s</span>
                </label>
              </div>
              <div className="overlay-timeline__sources">
                <div>
                  <span>Video</span>
                  <button
                    type="button"
                    className="overlay-source"
                    disabled={preparingPreview}
                    title={videoFile ? `${videoFile.name}. Choose another video` : undefined}
                    onClick={() => void chooseVideo()}
                  >
                    {videoFile ? videoFile.name : 'Choose video file'}
                  </button>
                </div>
                <label>
                  <span>Flight</span>
                  <select
                    className="overlay-source"
                    aria-label="Flight log"
                    value={flightId}
                    onChange={event => setFlightId(event.target.value)}
                  >
                    <option value="">Select a local flight</option>
                    {library.data.map(item => (
                      <option key={item.flightId} value={item.flightId}>
                        {item.sourceFilename}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <AlignmentTracks
                flight={flight}
                videoDuration={videoDuration}
                videoTime={videoTime}
                launchPoint={launchPoint}
                onSeek={seek}
                onLaunchPoint={setLaunchPoint}
              />
              {flightQuery.error && <ErrorBox>{message(flightQuery.error)}</ErrorBox>}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
