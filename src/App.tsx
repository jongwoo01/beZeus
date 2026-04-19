import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { Lightning } from './components/Lightning';
import { Logo } from './components/Logo';
import { Camera, CameraOff } from 'lucide-react';

interface ChargeParticle {
  id: number;
  kind: 'trail' | 'spark';
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  width: number;
  opacity: number;
}

interface StackItem {
  name: string;
  value: string;
  description: string;
}

type CameraPermissionState = 'checking' | 'prompt' | 'granted' | 'denied' | 'unsupported';
type CameraStreamState = 'idle' | 'requesting' | 'live' | 'interrupted' | 'error';

const STACK_ITEMS: StackItem[] = [
  { name: 'React + Vite', value: 'Core Foundation', description: '빠른 인터랙션 반복과 가벼운 프런트엔드 개발 환경' },
  { name: 'MediaPipe', value: 'Hand Tracking', description: '웹캠 손 추적과 랜드마크 인식을 담당하는 입력 레이어' },
  { name: 'WebGL', value: 'Custom Shaders', description: '번개와 발광 분위기를 실시간으로 만드는 렌더링 레이어' },
  { name: 'Motion', value: 'Fluid Animations', description: '상호작용 전환과 화면 리듬을 다듬는 애니메이션 레이어' },
];

const shouldShowHomeIntro = (path: string) => {
  if (path !== '/') return false;

  try {
    return !window.localStorage.getItem('be-zeus-home-intro-seen');
  } catch {
    return true;
  }
};

const ChargeResidualOverlay: React.FC<{ particles: ChargeParticle[] }> = ({ particles }) => {
  if (particles.length === 0) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="pointer-events-none absolute inset-0 z-[15]"
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-full w-full"
      >
        {particles.map((particle) => (
          <g key={particle.id}>
            <line
              x1={particle.x * 100}
              y1={particle.y * 100}
              x2={(particle.x - particle.vx * particle.length) * 100}
              y2={(particle.y - particle.vy * particle.length) * 100}
              stroke="white"
              strokeWidth={particle.width * (particle.kind === 'spark' ? 1.35 : 1.15)}
              strokeLinecap="round"
              opacity={particle.opacity * (particle.kind === 'spark' ? 1 : 0.92)}
            />
            <circle
              cx={particle.x * 100}
              cy={particle.y * 100}
              r={particle.width * (particle.kind === 'spark' ? 1.35 : 1.1)}
              fill="white"
              opacity={Math.min(1, particle.opacity * (particle.kind === 'spark' ? 1.2 : 1.08))}
            />
          </g>
        ))}
      </svg>
    </motion.div>
  );
};

export default function App() {
  // Removed unused mobileMenuOpen state
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');
  const [showHomeIntroModal, setShowHomeIntroModal] = useState(() => shouldShowHomeIntro(window.location.pathname || '/'));
  const [lightningHue, setLightningHue] = useState(230);
  const [intensity, setIntensity] = useState(0.0);
  const [isFist, setIsFist] = useState(true);
  const [cameraPermission, setCameraPermission] = useState<CameraPermissionState>('checking');
  const [cameraStreamState, setCameraStreamState] = useState<CameraStreamState>('idle');
  const [cameraMessage, setCameraMessage] = useState('효과를 시작할 때만 카메라 권한을 요청합니다.');
  const [chargeTrail, setChargeTrail] = useState<ChargeParticle[]>([]);
  const [lightningOrigin, setLightningOrigin] = useState({ x: 0.5, y: 0.5 });

  const videoRef = useRef<HTMLVideoElement>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const requestRef = useRef<number | null>(null);
  const chargeIdRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const trackCleanupRef = useRef<(() => void) | null>(null);
  const permissionStatusRef = useRef<PermissionStatus | null>(null);
  const interruptCameraRef = useRef<(message: string) => void>(() => { });
  const syncCameraPermissionRef = useRef<() => Promise<void>>(async () => { });
  const homeUiHasBeenHiddenRef = useRef(false);

  const hasCameraAccess = cameraStreamState === 'live';
  const isHomePage = pathname === '/';
  const isDocsPage = pathname === '/docs';
  const isSettingPage = pathname === '/setting';
  const shouldHideHomeUi = isHomePage && hasCameraAccess && !isFist;
  const shouldSnapHomeUiVisible = !shouldHideHomeUi && homeUiHasBeenHiddenRef.current;

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.3, delayChildren: 0.2 } }
  };

  const itemVariants: Variants = {
    hidden: { y: 20, opacity: 0 },
    visible: { y: 0, opacity: 1, transition: { duration: 0.5, ease: "easeOut" } }
  };

  const decayParticles = (
    particles: ChargeParticle[],
    target?: { x: number; y: number }
  ) =>
    particles
      .map((particle) => ({
        ...particle,
        vx: (particle.vx + ((target?.x ?? particle.x) - particle.x) * 0.018) * 0.92,
        vy: (particle.vy + ((target?.y ?? particle.y) - particle.y) * 0.018 - 0.00035) * 0.92,
        x: particle.x + (particle.vx + ((target?.x ?? particle.x) - particle.x) * 0.018) * 0.92,
        y: particle.y + (particle.vy + ((target?.y ?? particle.y) - particle.y) * 0.018 - 0.00035) * 0.92,
        opacity: particle.opacity * (particle.kind === 'spark' ? 0.78 : 0.875),
        length: particle.length * (particle.kind === 'spark' ? 0.94 : 0.985),
        width: particle.width * (particle.kind === 'spark' ? 0.97 : 0.992),
      }))
      .filter(
        (particle) =>
          particle.opacity > 0.035 &&
          particle.width > 0.045 &&
          particle.x >= -0.05 &&
          particle.x <= 1.05 &&
          particle.y >= -0.05 &&
          particle.y <= 1.05
      );

  const resetVisualState = () => {
    setIntensity(0);
    setIsFist(true);
    setChargeTrail([]);
  };

  const normalizePermissionState = (state: PermissionState): CameraPermissionState => {
    if (state === 'granted' || state === 'prompt' || state === 'denied') {
      return state;
    }

    return 'unsupported';
  };

  const cleanupStream = (stopTracks = true) => {
    if (trackCleanupRef.current) {
      trackCleanupRef.current();
      trackCleanupRef.current = null;
    }

    const stream = streamRef.current;
    if (stopTracks && stream) {
      stream.getTracks().forEach((track) => track.stop());
    }

    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const nextPath = window.location.pathname || '/';
      setPathname(nextPath);
      setShowHomeIntroModal(shouldShowHomeIntro(nextPath));
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    if (shouldHideHomeUi) {
      homeUiHasBeenHiddenRef.current = true;
    }
  }, [shouldHideHomeUi]);

  useEffect(() => {
    interruptCameraRef.current = (message: string) => {
      cleanupStream(false);
      resetVisualState();
      setCameraStreamState('interrupted');
      setCameraMessage(message);
    };

    syncCameraPermissionRef.current = async () => {
      if (permissionStatusRef.current) {
        permissionStatusRef.current.onchange = null;
      }
      permissionStatusRef.current = null;

      if (!('permissions' in navigator) || !navigator.permissions?.query) {
        setCameraPermission('unsupported');
        return;
      }

      try {
        const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
        permissionStatusRef.current = status;
        setCameraPermission(normalizePermissionState(status.state));
        status.onchange = () => {
          void syncCameraPermissionRef.current();
        };
      } catch {
        setCameraPermission('unsupported');
      }
    };
  });

  const stopCamera = () => {
    cleanupStream();
    resetVisualState();
    setCameraStreamState('idle');
    setCameraMessage('카메라를 중지했습니다. 필요할 때 다시 시작하세요.');
  };

  const startCamera = async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraStreamState('error');
      setCameraMessage('카메라는 HTTPS 또는 localhost 환경에서만 사용할 수 있습니다.');
      return;
    }

    cleanupStream();
    setCameraStreamState('requesting');
    setCameraMessage('브라우저 카메라 권한을 확인하고 있습니다.');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        const handleTrackEnded = () => {
          interruptCameraRef.current('카메라 연결이 끊겼습니다. 다시 시작해주세요.');
        };

        const handleTrackMuted = () => {
          setCameraMessage('카메라 입력이 일시 중단되었습니다.');
        };

        const handleTrackUnmuted = () => {
          setCameraMessage('카메라가 다시 연결되었습니다.');
          setCameraStreamState('live');
        };

        videoTrack.addEventListener('ended', handleTrackEnded);
        videoTrack.addEventListener('mute', handleTrackMuted);
        videoTrack.addEventListener('unmute', handleTrackUnmuted);

        trackCleanupRef.current = () => {
          videoTrack.removeEventListener('ended', handleTrackEnded);
          videoTrack.removeEventListener('mute', handleTrackMuted);
          videoTrack.removeEventListener('unmute', handleTrackUnmuted);
        };
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setCameraPermission('granted');
      setCameraStreamState('live');
      setCameraMessage('카메라가 활성화되었습니다.');
    } catch (err) {
      console.error('Error accessing camera:', err);

      const errorName = err instanceof DOMException ? err.name : 'UnknownError';

      if (errorName === 'NotAllowedError') {
        setCameraPermission('denied');
        setCameraStreamState('error');
        setCameraMessage('카메라가 차단되었습니다. 주소창의 사이트 권한에서 카메라를 허용해야 합니다.');
      } else if (errorName === 'NotFoundError') {
        setCameraStreamState('error');
        setCameraMessage('사용 가능한 카메라를 찾지 못했습니다.');
      } else if (errorName === 'NotReadableError' || errorName === 'AbortError') {
        setCameraStreamState('error');
        setCameraMessage('다른 앱이 카메라를 사용 중이거나 장치 접근에 실패했습니다.');
      } else {
        setCameraStreamState('error');
        setCameraMessage('카메라 시작에 실패했습니다. 브라우저 설정과 장치 상태를 확인해주세요.');
      }
    } finally {
      void syncCameraPermissionRef.current();
    }
  };

  const refreshCameraPermission = () => {
    void syncCameraPermissionRef.current();
  };

  const dismissHomeIntroModal = () => {
    setShowHomeIntroModal(false);

    try {
      window.localStorage.setItem('be-zeus-home-intro-seen', 'true');
    } catch {
      // Ignore storage failures and just close the modal for this session.
    }
  };

  const enableCameraFromHome = async () => {
    dismissHomeIntroModal();
    await startCamera();
  };

  const navigateTo = (nextPath: '/' | '/docs' | '/setting') => {
    if (window.location.pathname === nextPath) return;

    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
    setShowHomeIntroModal(shouldShowHomeIntro(nextPath));
  };

  useEffect(() => {
    let active = true;

    const initializeMediaPipe = async () => {
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
      );
      const handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "GPU"
        },
        runningMode: "VIDEO",
        numHands: 1,
      });

      if (active) {
        handLandmarkerRef.current = handLandmarker;
      }
    };

    void syncCameraPermissionRef.current();
    initializeMediaPipe();

    const handleDeviceChange = () => {
      const stream = streamRef.current;
      const videoTrack = stream?.getVideoTracks()[0];

      if (stream && (!stream.active || !videoTrack || videoTrack.readyState === 'ended')) {
        interruptCameraRef.current('카메라 장치 상태가 변경되었습니다. 다시 시작해주세요.');
      }
    };

    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    return () => {
      active = false;
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      if (handLandmarkerRef.current) handLandmarkerRef.current.close();
      if (permissionStatusRef.current) {
        permissionStatusRef.current.onchange = null;
      }
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      cleanupStream();
    };
  }, []);

  useEffect(() => {
    const detectHand = () => {
      const stream = streamRef.current;
      const videoTrack = stream?.getVideoTracks()[0];

      if (stream && (!stream.active || !videoTrack || videoTrack.readyState === 'ended')) {
        interruptCameraRef.current('카메라 스트림이 종료되었습니다. 다시 시작해주세요.');
        return;
      }

      if (
        videoRef.current &&
        videoRef.current.readyState >= 2 &&
        handLandmarkerRef.current
      ) {
        const startTimeMs = performance.now();
        const results = handLandmarkerRef.current.detectForVideo(videoRef.current, startTimeMs);

        if (results.landmarks && results.landmarks.length > 0) {
          const landmarks = results.landmarks[0].map((point) => ({
            x: 1 - point.x,
            y: point.y,
            z: point.z,
          }));

          const palmIndices = [0, 5, 9, 13, 17];
          const palmCenter = palmIndices.reduce(
            (acc, index) => {
              acc.x += landmarks[index].x;
              acc.y += landmarks[index].y;
              return acc;
            },
            { x: 0, y: 0 }
          );

          const nextOrigin = {
            x: palmCenter.x / palmIndices.length,
            y: palmCenter.y / palmIndices.length,
          };

          setLightningOrigin((prev) => ({
            x: prev.x * 0.82 + nextOrigin.x * 0.18,
            y: prev.y * 0.82 + nextOrigin.y * 0.18,
          }));

          const emitterPoints = [
            landmarks[4],
            landmarks[8],
            landmarks[12],
            landmarks[16],
            landmarks[20],
            nextOrigin,
          ];

          const emittedParticles = emitterPoints.flatMap((point, index) => {
            const burstCount = index === emitterPoints.length - 1 ? 2 : 3;

            return Array.from({ length: burstCount }, () => {
              const spread = index === emitterPoints.length - 1 ? 0.007 : 0.01;
              const jitterAngle = Math.random() * Math.PI * 2;
              const spawnX = Math.min(1, Math.max(0, point.x + Math.cos(jitterAngle) * spread));
              const spawnY = Math.min(1, Math.max(0, point.y + Math.sin(jitterAngle) * spread));
              const towardOriginX = nextOrigin.x - spawnX;
              const towardOriginY = nextOrigin.y - spawnY;
              const norm = Math.hypot(towardOriginX, towardOriginY) || 1;
              const tangentX = -towardOriginY / norm;
              const tangentY = towardOriginX / norm;
              const forward = index === emitterPoints.length - 1 ? 0.0018 : 0.0022 + Math.random() * 0.0012;
              const sideways = (Math.random() - 0.5) * 0.0018;

              return {
                id: chargeIdRef.current++,
                kind: 'trail' as const,
                x: spawnX,
                y: spawnY,
                vx: (towardOriginX / norm) * forward + tangentX * sideways,
                vy: (towardOriginY / norm) * forward + tangentY * sideways,
                length: index === emitterPoints.length - 1 ? 0.42 + Math.random() * 0.12 : 0.5 + Math.random() * 0.18,
                width: index === emitterPoints.length - 1 ? 0.105 + Math.random() * 0.025 : 0.115 + Math.random() * 0.035,
                opacity: index === emitterPoints.length - 1 ? 0.22 + Math.random() * 0.06 : 0.25 + Math.random() * 0.09,
              };
            });
          });

          const sparkParticles = [landmarks[4], landmarks[8], landmarks[12], landmarks[16], landmarks[20]].flatMap(
            (point) => {
              if (Math.random() > 0.3) return [];

              const angle = Math.random() * Math.PI * 2;
              const speed = 0.0035 + Math.random() * 0.003;

              return [
                {
                  id: chargeIdRef.current++,
                  kind: 'spark' as const,
                  x: point.x,
                  y: point.y,
                  vx: Math.cos(angle) * speed,
                  vy: Math.sin(angle) * speed,
                  length: 0.18 + Math.random() * 0.14,
                  width: 0.12 + Math.random() * 0.04,
                  opacity: 0.45 + Math.random() * 0.2,
                },
              ];
            }
          );

          setChargeTrail((prev) =>
            [...decayParticles(prev, nextOrigin), ...emittedParticles, ...sparkParticles].slice(-180)
          );

          // Check if hand is a fist
          // Simple logic: if fingertips are below MCPs (y mapped top-down)
          const fingertips = [8, 12, 16, 20];
          const mcps = [5, 9, 13, 17];

          let closedFingers = 0;
          for (let i = 0; i < 4; i++) {
            if (landmarks[fingertips[i]].y > landmarks[mcps[i]].y) {
              closedFingers++;
            }
          }

          const newIsFist = closedFingers >= 3;
          setIsFist(newIsFist);

          if (newIsFist) {
            setIntensity(0);
          } else {
            setIntensity(0.6);

            // Map position to hue
            const wrist = landmarks[0];
            const middleMcp = landmarks[9];

            // Rotation angle
            const dx = middleMcp.x - wrist.x;
            const dy = middleMcp.y - wrist.y;
            const angle = Math.atan2(dy, dx) * (180 / Math.PI);

            // X position 0 to 1 mapping to 0 to 360
            const xHue = wrist.x * 360;

            const finalHue = (xHue - angle * 2 + 360) % 360;
            setLightningHue(finalHue);
          }
        } else {
          // No hand detected, reset to dark
          setIntensity(0);
          setIsFist(true);
          setChargeTrail((prev) => decayParticles(prev));
        }
      }

      requestRef.current = requestAnimationFrame(detectHand);
    };

    if (hasCameraAccess) {
      requestRef.current = requestAnimationFrame(detectHand);
    }

    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [hasCameraAccess]);

  return (
    <div className="relative w-full h-screen bg-black text-white overflow-hidden font-sans">

      {/* Hidden Video element for webcam */}
      <video
        ref={videoRef}
        style={{ display: 'none' }}
        playsInline
        autoPlay
        muted
      />

      {/* Main Lightning Background Layer */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1 }}
        className="absolute inset-0 z-0"
      >
        <div className="absolute top-0 w-full left-1/2 transform -translate-x-1/2 h-full transition-opacity duration-700 ease-in-out" style={{ opacity: isFist ? 0.05 : 1 }}>
          <Lightning
            hue={lightningHue}
            xOffset={0}
            originX={lightningOrigin.x}
            originY={lightningOrigin.y}
            speed={1.6}
            intensity={isFist ? 0.0 : intensity}
            size={2}
          />
        </div>


        {/* Glowing aura that turns off when fist is closed */}
        <div
          className="absolute top-[55%] left-1/2 transform -translate-x-1/2 w-[800px] h-[800px] rounded-full blur-3xl transition-opacity duration-1000"
          style={{
            background: `radial-gradient(circle, hsla(${lightningHue}, 80%, 50%, 0.15) 0%, transparent 70%)`,
            opacity: isFist ? 0 : 1
          }}
        />
      </motion.div>

      {/* Extreme Dark Overlay when fist is closed to simulate "pitch black" */}
      <div
        className="absolute inset-0 bg-black z-10 pointer-events-none transition-opacity duration-700 ease-in-out"
        style={{ opacity: isFist ? 0.8 : 0 }}
      />

      <AnimatePresence>
        {chargeTrail.length > 0 && <ChargeResidualOverlay particles={chargeTrail} />}
      </AnimatePresence>

      {/* Content wrapper */}
      <div className="relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 h-screen flex flex-col justify-between">

        {/* Header / Navigation */}
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: shouldHideHomeUi ? 0 : 1 }}
          transition={{ duration: shouldHideHomeUi ? 0.2 : shouldSnapHomeUiVisible ? 0 : 0.5 }}
          className={`px-4 sm:px-6 backdrop-blur-md bg-black/30 border border-white/5 rounded-[1.75rem] py-3 sm:py-4 flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center transition-opacity duration-300 ${shouldHideHomeUi ? 'pointer-events-none' : ''}`}
        >
          <div className="flex w-full items-center justify-start sm:w-auto sm:justify-start sm:gap-6">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="flex items-center gap-3 transition-opacity duration-200 hover:opacity-85"
            >
              <Logo className="w-6 h-6" />
              <span className="font-semibold tracking-wide">BeZeus</span>
            </button>
          </div>

          <div className="flex w-full items-center justify-center gap-2 sm:w-auto sm:justify-end sm:gap-8">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className={`rounded-full px-3 py-2 text-sm transition-colors duration-300 sm:px-0 sm:py-0 ${isHomePage ? 'bg-white/10 text-white sm:bg-transparent' : 'text-gray-300 hover:text-white'}`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/setting')}
              className={`rounded-full px-3 py-2 text-sm transition-colors duration-300 sm:px-0 sm:py-0 ${isSettingPage ? 'bg-white/10 text-white sm:bg-transparent' : 'text-gray-300 hover:text-white'}`}
            >
              Setting
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/docs')}
              className={`rounded-full px-3 py-2 text-sm transition-colors duration-300 sm:px-0 sm:py-0 ${isDocsPage ? 'bg-white/10 text-white sm:bg-transparent' : 'text-gray-300 hover:text-white'}`}
            >
              Docs
            </button>
          </div>
        </motion.div>


        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="w-full relative flex-grow pointer-events-none"
        />


        {/* Hero Central Content */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: shouldHideHomeUi ? 0 : 1 }}
          transition={{ duration: shouldHideHomeUi ? 0.2 : shouldSnapHomeUiVisible ? 0 : 0.5 }}
          className={`${shouldHideHomeUi ? 'pointer-events-none' : ''}`}
        >
          <motion.div
            variants={containerVariants}
            initial="hidden"
            animate="visible"
            className={`relative z-30 flex flex-col items-center text-center max-w-3xl mx-auto pb-20 ${isHomePage ? '-translate-y-12 md:-translate-y-16' : ''}`}
          >
          <motion.div variants={itemVariants} className="mb-6 flex gap-3 flex-col sm:flex-row">
            {isDocsPage ? (
              <>
                <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
                  /docs
                </span>
                <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
                  Interactive Rendering Stack
                </span>
              </>
            ) : isSettingPage ? (
              <>
                <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
                  /setting
                </span>
                <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
                  Camera Control Center
                </span>
              </>
            ) : (
              <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
                Live Thunder Interface
              </span>
            )}
          </motion.div>

          <motion.h1
            variants={itemVariants}
            className="text-5xl md:text-7xl font-light mb-4 tracking-tight"
          >
            {isDocsPage ? (
              <>
                Real-Time <span className="font-semibold" style={{ color: `hsl(${lightningHue}, 80%, 70%)`, transition: 'color 0.5s ease-out' }}>Stack</span>
              </>
            ) : isSettingPage ? (
              <>
                Camera <span className="font-semibold" style={{ color: `hsl(${lightningHue}, 80%, 70%)`, transition: 'color 0.5s ease-out' }}>Setting</span>
              </>
            ) : (
              <>
                Be <span className="font-semibold" style={{ color: `hsl(${lightningHue}, 80%, 70%)`, transition: 'color 0.5s ease-out' }}>Zeus</span>
              </>
            )}
          </motion.h1>

          <motion.p
            variants={itemVariants}
            className="text-gray-400 mb-10 max-w-xl text-lg font-light leading-relaxed"
          >
            {isDocsPage
              ? 'MediaPipe 손 추적 입력, WebGL 렌더링, 애니메이션 레이어를 한 화면에서 포함하는 프로젝트입니다.'
              : isSettingPage
                ? '카메라 권한, 스트림 상태, 제스처 사용법은 여기서만 관리합니다. 홈은 인터랙션 자체에만 집중합니다.'
                : 'The power of the Thunder, in the palm of your hand.'}
          </motion.p>

          {isHomePage && (
            <motion.div variants={itemVariants} className="mb-8 max-w-2xl">
              <p className="text-sm leading-7 text-white/58">
                손을 카메라 앞에 활짝 펴서 번개를 생성해보세요.
              </p>
              <p className="mt-2 text-xs leading-6 text-white/38">
                Open your hand wide in front of the camera to summon lightning.
              </p>
            </motion.div>
          )}

          {isDocsPage && (
            <>
              <motion.div
                variants={itemVariants}
                className="mb-5 grid w-full max-w-3xl gap-3 text-left sm:grid-cols-2"
              >
                {STACK_ITEMS.map((item) => (
                  <div
                    key={item.name}
                    className="rounded-2xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur-md"
                  >
                    <div className="mb-1 text-xs uppercase tracking-[0.24em] text-white/35">{item.value}</div>
                    <div className="mb-2 text-lg font-medium text-white">{item.name}</div>
                    <p className="text-sm leading-6 text-white/65">{item.description}</p>
                  </div>
                ))}
              </motion.div>

              <motion.div
                variants={itemVariants}
                className="mb-8 w-full max-w-3xl rounded-2xl border border-white/10 bg-white/5 px-5 py-4 text-left backdrop-blur-md"
              >
                <div className="mb-2 text-xs uppercase tracking-[0.24em] text-white/35">Reference</div>
                <p className="text-sm leading-6 text-white/65">
                  Visual effect reference:{' '}
                  <a
                    href="https://21st.dev/community/components/rubenerik/hero-odyssey/default"
                    target="_blank"
                    rel="noreferrer"
                    className="text-white underline decoration-white/30 underline-offset-4 transition-colors hover:text-white/80"
                  >
                    Hero Odyssey by rubenerik on 21st
                  </a>
                </p>
              </motion.div>
            </>
          )}

          {isSettingPage ? (
            <>
              <motion.div
                variants={itemVariants}
                className="mb-4 w-full max-w-3xl rounded-3xl border border-white/10 bg-white/6 p-6 text-left backdrop-blur-md"
              >
                <div className="mb-4 flex items-center gap-3 text-white">
                  {hasCameraAccess ? <Camera className="h-5 w-5 text-green-400" /> : <CameraOff className="h-5 w-5 text-white/70" />}
                  <div>
                    <div className="text-sm uppercase tracking-[0.22em] text-white/35">Camera State</div>
                    <div className="text-lg font-medium">Permission {cameraPermission} / Stream {cameraStreamState}</div>
                  </div>
                </div>
                <p className="text-sm leading-6 text-white/70">{cameraMessage}</p>
                {cameraPermission === 'denied' && (
                  <p className="mt-3 text-xs leading-5 text-amber-200/80">
                    대부분의 브라우저는 한 번 차단된 카메라를 자동으로 다시 묻지 않습니다. 주소창의 사이트 권한에서 카메라를 허용한 뒤 다시 시도하세요.
                  </p>
                )}
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={hasCameraAccess ? stopCamera : startCamera}
                    disabled={cameraStreamState === 'requesting' || cameraPermission === 'denied'}
                    className="rounded-full bg-white px-6 py-3 text-sm font-medium text-black transition-colors hover:bg-gray-200 disabled:bg-white/50 disabled:text-black/60"
                  >
                    {hasCameraAccess ? 'Stop Camera' : cameraStreamState === 'requesting' ? 'Requesting Camera...' : 'Enable Camera'}
                  </button>
                  <button
                    type="button"
                    onClick={refreshCameraPermission}
                    className="rounded-full border border-white/10 bg-white/5 px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
                  >
                    Refresh Status
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('/')}
                    className="rounded-full border border-white/10 bg-transparent px-6 py-3 text-sm font-medium text-white/75 transition-colors hover:border-white/20 hover:text-white"
                  >
                    Back Home
                  </button>
                </div>
              </motion.div>

              <motion.div
                variants={itemVariants}
                className="grid w-full max-w-3xl gap-3 text-left sm:grid-cols-3"
              >
                <div className="rounded-2xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur-md">
                  <div className="mb-2 text-xs uppercase tracking-[0.22em] text-white/35">Gesture</div>
                  <div className="text-sm text-white">✊ 주먹 쥐기</div>
                  <p className="mt-2 text-sm leading-6 text-white/60">장면이 어두워지고 번개 출력이 멈춥니다.</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur-md">
                  <div className="mb-2 text-xs uppercase tracking-[0.22em] text-white/35">Gesture</div>
                  <div className="text-sm text-white">🖐 손 펴기</div>
                  <p className="mt-2 text-sm leading-6 text-white/60">손가락 끝과 손바닥 중심에서 번개가 다시 살아납니다.</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur-md">
                  <div className="mb-2 text-xs uppercase tracking-[0.22em] text-white/35">Gesture</div>
                  <div className="text-sm text-white">✋ 손 이동과 회전</div>
                  <p className="mt-2 text-sm leading-6 text-white/60">손목 각도와 위치에 따라 번개 색이 바뀝니다.</p>
                </div>
              </motion.div>
            </>
          ) : isHomePage ? (
            <motion.button
              variants={itemVariants}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => {
                if (hasCameraAccess) {
                  stopCamera();
                  return;
                }

                void enableCameraFromHome();
              }}
              disabled={cameraStreamState === 'requesting'}
              className="rounded-full border border-white/10 bg-white/10 px-8 py-4 text-sm font-medium text-white transition-colors hover:bg-white/16"
            >
              {cameraStreamState === 'requesting'
                ? 'Requesting Camera...'
                : hasCameraAccess
                  ? 'Disable Camera'
                  : 'Enable Camera to be Zeus.'}
            </motion.button>
          ) : null}
          </motion.div>
        </motion.div>
      </div>

      <AnimatePresence>
        {isHomePage && showHomeIntroModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/58 px-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ y: 16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 12, opacity: 0 }}
              className="w-full max-w-lg rounded-3xl border border-white/10 bg-black/80 p-6 text-left shadow-[0_30px_120px_rgba(0,0,0,0.45)]"
            >
              <div className="mb-2 text-xs uppercase tracking-[0.24em] text-white/35">Prepare</div>
              <h2 className="mb-3 text-2xl font-medium text-white">Prepare to channel thunder.</h2>
              <p className="text-sm leading-6 text-white/65">
                Set up your camera in <code>/setting</code> to begin.
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => {
                    void enableCameraFromHome();
                  }}
                  disabled={cameraStreamState === 'requesting'}
                  className="rounded-full bg-white px-5 py-3 text-sm font-medium text-black transition-colors hover:bg-gray-200"
                >
                  {cameraStreamState === 'requesting' ? 'Requesting Camera...' : 'Enable Camera to be Zeus.'}
                </button>
                <button
                  type="button"
                  onClick={dismissHomeIntroModal}
                  className="rounded-full border border-white/10 bg-white/5 px-5 py-3 text-sm font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                >
                  Not Now
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
