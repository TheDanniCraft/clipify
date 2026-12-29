import React from "react";
import { Composition, Still } from "remotion";
import { Clipped, ClippedThumb } from "./clipped/Clipped";
import { TOTAL as CLIPPED_TOTAL } from "./clipped/timeline";
import { ClipsOnce } from "./clips-once/ClipsOnce";
import { ClipsOnceThumb } from "./clips-once/Thumb";
import { TOTAL as CLIPS_ONCE_TOTAL } from "./clips-once/timeline";
import { SIZES } from "./shared/format";
import { FPS } from "./shared/lib";

/** Every narrated short. Each entry is rendered as 9:16, 4:5 and 16:9 and gets one cover image per format. */
const VIDEOS = [
	{ id: "ClipsOnce", video: ClipsOnce, thumb: ClipsOnceThumb, total: CLIPS_ONCE_TOTAL },
	{ id: "Clipped", video: Clipped, thumb: ClippedThumb, total: CLIPPED_TOTAL },
];
const FORMATS = [
	{ suffix: "9x16", size: SIZES.tall },
	{ suffix: "4x5", size: SIZES.feed },
	{ suffix: "16x9", size: SIZES.wide },
];

export const ClipifyShorts: React.FC = () => (
	<>
		{VIDEOS.flatMap(({ id, video, thumb, total }) =>
			FORMATS.map(({ suffix, size: [width, height] }) => (
				<React.Fragment key={id + suffix}>
					<Composition id={`${id}-${suffix}`} component={video} width={width} height={height} fps={FPS} durationInFrames={total} defaultProps={{ bgm: true }} />
					<Still id={`${id}-thumb-${suffix}`} component={thumb} width={width} height={height} />
				</React.Fragment>
			)),
		)}
	</>
);
