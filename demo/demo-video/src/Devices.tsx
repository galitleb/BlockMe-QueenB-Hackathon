import { Video } from "@remotion/media";
import {
  CanvasImage,
  Img,
  Easing,
  Interactive,
  Track,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const INK = "#0d0c22";
const FONT = "'Mona Sans', Heebo, sans-serif";
const clamp = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;

// Slightly oversized to crop the desktop window edges out of the recording.
const recording: React.CSSProperties = {
  position: "absolute",
  width: 701,
  height: 862,
  left: -5,
  top: -5,
};

export const ChildTablet: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <div
      style={{
        position: "absolute",
        left: 992,
        top: 138,
        width: 736,
        height: 894,
        borderRadius: 48,
        background: INK,
        boxShadow: "0 40px 80px rgba(13,12,34,.28)",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 22,
          top: 22,
          width: 691,
          height: 850,
          borderRadius: 28,
          overflow: "hidden",
          background: "white",
        }}
      >
        <CanvasImage src={staticFile("child-final.png")} style={recording} />
        <Track name="Child recording">
          <Video
            name="Conversation"
            src={staticFile("child-chat.mov")}
            trimBefore={0.5 * fps}
            durationInFrames={82.2 * fps}
            style={recording}
            muted
          />
          <Video
            name="Block on Instagram"
            src={staticFile("child-chat.mov")}
            from={82.2 * fps}
            trimBefore={83.3 * fps}
            durationInFrames={7.2 * fps}
            style={recording}
            muted
          />
          <Video
            name="Chat stays hidden"
            src={staticFile("child-chat.mov")}
            from={89.4 * fps}
            trimBefore={91.9 * fps}
            durationInFrames={8 * fps}
            style={recording}
            muted
          />
        </Track>
      </div>
    </div>
  );
};

const LockScreen: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "linear-gradient(165deg,#3a3270,#8a5a9c 55%,#e58aa9)",
        color: "white",
        textAlign: "center",
        fontFamily: FONT,
      }}
    >
      <div style={{ marginTop: 92, fontSize: 20, fontWeight: 500 }} dir="rtl">
        יום רביעי, 23 בדצמבר
      </div>
      <div style={{ fontSize: 92, fontWeight: 600, lineHeight: 1.1 }}>3:35</div>
      <Interactive.Div
        name="Email notification"
        dir="rtl"
        style={{
          position: "absolute",
          left: 14,
          right: 14,
          top: 290,
          padding: 14,
          boxSizing: "border-box",
          display: "flex",
          gap: 12,
          alignItems: "center",
          textAlign: "right",
          borderRadius: 24,
          background: "rgba(255,255,255,.94)",
          color: INK,
          opacity: interpolate(frame, [93.4 * fps, 93.6 * fps], [0, 1], clamp),
          translate: interpolate(
            frame,
            [93.4 * fps, 94 * fps],
            ["0px -50px", "0px 0px"],
            { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) },
          ),
          scale: interpolate(
            frame,
            [95.7 * fps, 95.85 * fps, 96 * fps],
            [1, 0.95, 1],
            clamp,
          ),
        }}
      >
        <Img
          src={staticFile("favicon.svg")}
          style={{ width: 46, height: 46 }}
        />
        <div style={{ flex: 1 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 17,
              fontWeight: 700,
            }}
          >
            <span>Block4Me</span>
            <span style={{ fontSize: 14, fontWeight: 400, color: "#524b63" }}>
              עכשיו
            </span>
          </div>
          <div style={{ fontSize: 19, marginTop: 2 }}>זוהתה הודעה חמורה</div>
        </div>
      </Interactive.Div>
    </div>
  );
};

export const ParentPhone: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div
      style={{
        position: "absolute",
        left: 317,
        top: 158,
        width: 406,
        height: 854,
        borderRadius: 66,
        background: INK,
        boxShadow: "0 40px 80px rgba(13,12,34,.28)",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 12,
          top: 12,
          width: 382,
          height: 830,
          borderRadius: 54,
          overflow: "hidden",
        }}
      >
        <LockScreen />
        <Interactive.Div
          name="Parent email"
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 54,
            overflow: "hidden",
            opacity: interpolate(frame, [96 * fps, 96.15 * fps], [0, 1], clamp),
            scale: interpolate(frame, [96 * fps, 96.5 * fps], [0.8, 1], {
              ...clamp,
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            }),
          }}
        >
          <CanvasImage
            src={staticFile("parent-email.jpg")}
            style={{ width: 382, height: 830 }}
          />
        </Interactive.Div>
        {/* Covers the status text inside the screenshot's own island. */}
        <div
          style={{
            position: "absolute",
            left: 112,
            top: 12,
            width: 159,
            height: 32,
            borderRadius: 16,
            background: "black",
          }}
        />
      </div>
    </div>
  );
};
