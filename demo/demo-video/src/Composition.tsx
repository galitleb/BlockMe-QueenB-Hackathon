import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Img,
  Easing,
  Interactive,
  Track,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { ChildTablet, ParentPhone } from "./Devices";
import { SeverityCaption } from "./Highlights";
import "./fonts.css";

const clamp = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;
const ease = Easing.bezier(0.65, 0, 0.35, 1);

type Props = {
  readonly childLabel: string;
  readonly parentLabel: string;
};

const label: React.CSSProperties = {
  position: "absolute",
  top: 46,
  width: 736,
  textAlign: "center",
  fontFamily: "'Mona Sans', Heebo, sans-serif",
  fontSize: 48,
  fontWeight: 700,
  color: "#0d0c22",
};

const AlertPath: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <>
      <Interactive.Div
        name="Alert path"
        style={{
          position: "absolute",
          left: 741,
          top: 582,
          width: 233,
          borderTop: "6px dotted #ea4c89",
          clipPath: `inset(0px 0px 0px ${interpolate(
            frame,
            [110.6 * fps, 111.4 * fps],
            [100, 0],
            { ...clamp, easing: ease },
          )}%)`,
        }}
      />
      <Interactive.Div
        name="Alert shield"
        style={{
          position: "absolute",
          left: 822,
          top: 549,
          width: 72,
          height: 72,
          opacity: interpolate(
            frame,
            [110.5 * fps, 110.7 * fps, 111.25 * fps, 111.45 * fps],
            [0, 1, 1, 0],
            clamp,
          ),
          translate: interpolate(
            frame,
            [110.6 * fps, 111.4 * fps],
            ["100px 0px", "-100px 0px"],
            { ...clamp, easing: ease },
          ),
        }}
      >
        <Img
          src={staticFile("favicon.svg")}
          style={{ width: 72, height: 72 }}
        />
      </Interactive.Div>
    </>
  );
};

export const Demo: React.FC<Props> = ({ childLabel, parentLabel }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#f0ecff", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: -230,
          top: 640,
          width: 700,
          height: 700,
          borderRadius: "50%",
          background: "#ffecc0",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 1490,
          top: -260,
          width: 640,
          height: 640,
          borderRadius: "50%",
          background: "#d3efe5",
        }}
      />
      {/* Camera: outer = zoom, inner = pan (960 - focusX, 540 - focusY). */}
      <Interactive.Div
        name="Camera zoom"
        style={{
          position: "absolute",
          inset: 0,
          scale: interpolate(
            frame,
            [
              2 * fps,
              3.6 * fps,
              30.9 * fps,
              32.1 * fps,
              36.2 * fps,
              37.4 * fps,
              55.3 * fps,
              56.6 * fps,
              63.2 * fps,
              64.4 * fps,
              83.8 * fps,
              85 * fps,
              88 * fps,
              89.2 * fps,
              92.4 * fps,
              93.4 * fps,
              100.4 * fps,
              101.8 * fps,
              108.8 * fps,
              110.3 * fps,
              114.2 * fps,
              115.8 * fps,
              123 * fps,
              124.6 * fps,
            ],
            [
              1, 1.5, 1.5, 2.8, 2.8, 1.5, 1.5, 2.3, 2.3, 1.5, 1.5, 2.1, 2.1,
              2.4, 2.4, 2.8, 2.8, 1.17, 1.17, 1, 1, 2.5, 2.5, 1,
            ],
            { ...clamp, easing: ease },
          ),
        }}
      >
        <Interactive.Div
          name="Camera pan"
          style={{
            position: "absolute",
            inset: 0,
            translate: interpolate(
              frame,
              [
                2 * fps,
                3.6 * fps,
                30.9 * fps,
                32.1 * fps,
                36.2 * fps,
                37.4 * fps,
                55.3 * fps,
                56.6 * fps,
                63.2 * fps,
                64.4 * fps,
                83.8 * fps,
                85 * fps,
                88 * fps,
                89.2 * fps,
                92.4 * fps,
                93.4 * fps,
                100.4 * fps,
                101.8 * fps,
                108.8 * fps,
                110.3 * fps,
                114.2 * fps,
                115.8 * fps,
                123 * fps,
                124.6 * fps,
              ],
              [
                "-400px 0px",
                "-400px -150px",
                "-400px -150px",
                "-330px -290px",
                "-330px -290px",
                "-400px -150px",
                "-400px -150px",
                "-400px -275px",
                "-400px -275px",
                "-400px -150px",
                "-400px -150px",
                "-400px -270px",
                "-400px -270px",
                "-400px -48px",
                "-400px -48px",
                "-500px -310px",
                "-500px -310px",
                "-400px -45px",
                "-400px -45px",
                "-62px 0px",
                "-62px 0px",
                "440px 145px",
                "440px 145px",
                "-62px 0px",
              ],
              { ...clamp, easing: ease },
            ),
          }}
        >
          <div style={{ ...label, left: 992 }} dir="rtl">
            {childLabel}
          </div>
          <ChildTablet />
          <Interactive.Div
            name="Parent side"
            style={{
              position: "absolute",
              inset: 0,
              opacity: interpolate(
                frame,
                [108.8 * fps, 109.6 * fps],
                [0, 1],
                clamp,
              ),
              translate: interpolate(
                frame,
                [108.8 * fps, 110.4 * fps],
                ["-300px 0px", "0px 0px"],
                { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) },
              ),
            }}
          >
            <div style={{ ...label, left: 152 }} dir="rtl">
              {parentLabel}
            </div>
            <ParentPhone />
          </Interactive.Div>
          <AlertPath />
        </Interactive.Div>
      </Interactive.Div>
      <Track name="Severity captions">
        <SeverityCaption
          name="Severity 1 caption"
          from={32 * fps}
          durationInFrames={4.3 * fps}
          level="חומרה 1"
          text="אזהרה וכפתור דיווח"
          color="#ffd98a"
        />
        <SeverityCaption
          name="Severity 2 caption"
          from={56.6 * fps}
          durationInFrames={5.4 * fps}
          level="חומרה 2"
          text="ההודעה מוסתרת"
          color="#ffb48a"
        />
        <SeverityCaption
          name="Severity 3 caption"
          from={89.3 * fps}
          durationInFrames={10.9 * fps}
          level="חומרה 3"
          text="חסימה ודיווח אוטומטיים"
          color="#ff9dbf"
        />
      </Track>
      <Audio
        name="Notification chime"
        src={staticFile("notification.wav")}
        from={111.4 * fps}
      />
    </AbsoluteFill>
  );
};
