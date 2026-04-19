import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { Lightning } from './components/Lightning';
import { Camera, CameraOff, Sparkles } from 'lucide-react';

interface HandLandmarkPoint {
  x: number;
  y: number;
  z: number;
}

interface FeatureItemProps {
  name: string;
  value: string;
  position: string;
}

const FeatureItem: React.FC<FeatureItemProps> = ({ name, value, position }) => {
  return (
    <div className={`absolute ${position} z-10 group transition-all duration-300 hover:scale-110 hidden md:block`}>
      <div className="flex items-center gap-2 relative">
        <div className="relative">
          <div className="w-2 h-2 bg-white rounded-full group-hover:animate-pulse"></div>
          <div className="absolute -inset-1 bg-white/20 rounded-full blur-sm opacity-70 group-hover:opacity-100 transition-opacity duration-300"></div>
        </div>
        <div className="text-white relative">
          <div className="font-medium group-hover:text-white transition-colors duration-300">{name}</div>
          <div className="text-white/70 text-sm group-hover:text-white/70 transition-colors duration-300">{value}</div>
          <div className="absolute -inset-2 bg-white/10 rounded-lg blur-md opacity-70 group-hover:opacity-100 transition-opacity duration-300 -z-10"></div>
        </div>
      </div>
    </div>
  );
};

const HandLandmarkOverlay: React.FC<{ landmarks: HandLandmarkPoint[] | null }> = ({
  landmarks,
}) => {
  if (!landmarks || landmarks.length === 0) return null;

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
        {landmarks.map((point, index) => (
          <circle
            key={index}
            cx={point.x * 100}
            cy={point.y * 100}
            r="0.38"
            fill="white"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </motion.div>
  );
};

export default function App() {
  // Removed unused mobileMenuOpen state
  const [lightningHue, setLightningHue] = useState(230);
  const [intensity, setIntensity] = useState(0.0);
  const [isFist, setIsFist] = useState(true);
  const [hasCameraAccess, setHasCameraAccess] = useState<boolean | null>(null);
  const [handLandmarks, setHandLandmarks] = useState<HandLandmarkPoint[] | null>(null);
  const [lightningOrigin, setLightningOrigin] = useState({ x: 0.5, y: 0.5 });
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const requestRef = useRef<number | null>(null);

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.3, delayChildren: 0.2 } }
  };

  const itemVariants: Variants = {
    hidden: { y: 20, opacity: 0 },
    visible: { y: 0, opacity: 1, transition: { duration: 0.5, ease: "easeOut" } }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { width: 640, height: 480 } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setHasCameraAccess(true);
      }
    } catch (err) {
      console.error("Error accessing camera:", err);
      setHasCameraAccess(false);
    }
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
        startCamera();
      }
    };

    initializeMediaPipe();

    return () => {
      active = false;
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      if (handLandmarkerRef.current) handLandmarkerRef.current.close();
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    const detectHand = () => {
      if (
        videoRef.current &&
        videoRef.current.readyState >= 2 &&
        handLandmarkerRef.current
      ) {
        let startTimeMs = performance.now();
        const results = handLandmarkerRef.current.detectForVideo(videoRef.current, startTimeMs);

        if (results.landmarks && results.landmarks.length > 0) {
          const landmarks = results.landmarks[0].map((point) => ({
            x: 1 - point.x,
            y: point.y,
            z: point.z,
          }));
          setHandLandmarks(
            landmarks.map((point) => ({
              x: point.x,
              y: point.y,
              z: point.z,
            }))
          );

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
          
          // Check if hand is a fist
          // Simple logic: if fingertips are below MCPs (y mapped top-down)
          const fingertips = [8, 12, 16, 20];
          const mcps = [5, 9, 13, 17];
          
          let closedFingers = 0;
          for(let i = 0; i < 4; i++) {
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
          setHandLandmarks(null);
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
        {handLandmarks && <HandLandmarkOverlay landmarks={handLandmarks} />}
      </AnimatePresence>

      {/* Content wrapper */}
      <div className="relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 h-screen flex flex-col justify-between">
        
        {/* Header / Navigation */}
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.5 }}
          className="px-6 backdrop-blur-md bg-black/30 border border-white/5 rounded-full py-4 flex justify-between items-center"
        >
          <div className="flex items-center gap-3">
            <Sparkles className="w-6 h-6 text-white" />
            <span className="font-semibold tracking-wide hidden sm:block">Hero Odyssey</span>
          </div>
          
          <div className="hidden md:flex items-center space-x-8">
            {['Start', 'Home', 'Contacts', 'Docs'].map((item) => (
              <button key={item} className="text-sm text-gray-300 hover:text-white transition-colors duration-300">
                {item}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs">
              {hasCameraAccess ? (
                <><Camera className="w-4 h-4 text-green-400" /> <span className="text-gray-300">Cam Active</span></>
              ) : (
                <><CameraOff className="w-4 h-4 text-red-400" /> <span className="text-gray-300">Waiting...</span></>
              )}
            </div>
            <button className="px-5 py-2 bg-white/10 backdrop-blur-sm rounded-full text-sm font-medium hover:bg-white/20 transition-colors border border-white/10">
              Launch App
            </button>
          </div>
        </motion.div>


        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="w-full relative flex-grow pointer-events-none"
        >
          {/* We only render decorative features when hand is open (not fist) */}
          <AnimatePresence>
            {!isFist && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="w-full h-full absolute"
              >
                <FeatureItem name="React + Vite" value="Core Foundation" position="left-[5%] top-[20%]" />
                <FeatureItem name="MediaPipe" value="Hand Tracking" position="left-[15%] top-[50%]" />
                <FeatureItem name="WebGL" value="Custom Shaders" position="right-[15%] top-[30%]" />
                <FeatureItem name="Motion" value="Fluid Animations" position="right-[5%] top-[60%]" />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>


        {/* Hero Central Content */}
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="relative z-30 flex flex-col items-center text-center max-w-3xl mx-auto pb-20"
        >
          <motion.div variants={itemVariants} className="mb-6 flex gap-3 flex-col sm:flex-row">
            <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
              ✊ 주먹 쥐기: 깜깜해짐
            </span>
            <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
              🖐 주먹 펴기: 번개 발동
            </span>
            <span className="px-4 py-2 rounded-full border border-white/10 bg-white/5 text-xs text-gray-300 backdrop-blur-md">
              ✋ 손 돌리기 & 이동: 색 변환
            </span>
          </motion.div>

          <motion.h1
            variants={itemVariants}
            className="text-5xl md:text-7xl font-light mb-4 tracking-tight"
          >
            Create <span className="font-semibold" style={{ color: `hsl(${lightningHue}, 80%, 70%)`, transition: 'color 0.5s ease-out' }}>Magic</span>
          </motion.h1>

          <motion.p
            variants={itemVariants}
            className="text-gray-400 mb-10 max-w-xl text-lg font-light leading-relaxed"
          >
            Control the digital world with your bare hands. Use your webcam to cast lightning, shift reality, and explore visual poetry.
          </motion.p>
          
          <motion.button
            variants={itemVariants}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="px-8 py-4 bg-white text-black font-medium rounded-full hover:bg-gray-200 transition-colors shadow-[0_0_40px_rgba(255,255,255,0.3)]"
          >
            Experience Now
          </motion.button>
        </motion.div>
      </div>
    </div>
  );
}
