// Writes the clip editor's film.json from the film's own description of itself.
//   node tools/render.mjs --site site --format landscape --info > out/info.json
//   node tools/write_film_json.mjs out/info.json <editor folder>/film.json ../<film name>-16x9.mp4
// The video path is relative to the editor's folder. Clip times stay in seconds; the editor turns them into frames.
import fs from 'node:fs';

const [infoPath, outPath, video] = process.argv.slice(2);
const info = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
if (!info.clips?.length) throw new Error('This cut of the film lists no clips.');
fs.writeFileSync(outPath, JSON.stringify({ video, clips: info.clips }, null, 2) + '\n');
console.log(`${outPath}: ${info.clips.length} clips, ${info.duration}s`);
