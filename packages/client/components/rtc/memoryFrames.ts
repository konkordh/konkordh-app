/**
 * Konkord (friends' streams fell to 5-15 FPS while they played
 * a heavy game): with the graphics card full, each frame waits in line behind
 * the game's, and the browser hands them to the encoder one at a time, waiting
 * for the card on every one. Here several frames are in line at once: each is
 * turned into what
 * the encoder takes (I420) on the card and read back when it is done, without
 * anyone standing still. The encoder then gets pictures in memory, which take
 * it 3 to 5 ms with the card full. Same game: 38.7 FPS, 46 ms each.
 *
 * It costs the processor a copy of every frame, so it is used only once the
 * card proves busy (see SharedEncoder). In a worker: a minimized page's
 * timers run once a second, a worker's don't.
 */

/** Frames in line on the card at once; more are dropped */
const MAX_WAITING = 6;

/**
 * Where each part of an I420 picture of this size goes: rows are read back in
 * groups of 4 bytes, so they are kept a multiple of 8 wide and the picture a
 * multiple of 4 tall (the rest is padding, never shown)
 */
export function i420Layout(width: number, height: number) {
  const stride = Math.ceil(width / 8) * 8;
  const rows = Math.ceil(height / 4) * 4;
  return {
    stride,
    rows,
    size: (stride * rows * 3) / 2,
    planes: [
      { offset: 0, stride },
      { offset: stride * rows, stride: stride / 2 },
      { offset: (stride * rows * 5) / 4, stride: stride / 2 },
    ],
  };
}

/**
 * The worker's own code (a worker made from text starts without another file
 * to fetch). Takes { frame, width, height, stride, rows }, answers with the
 * picture's bytes in the same order, or { failed }.
 * The frame is drawn on a 2D canvas first: given straight to WebGL, a frame
 * captured on the graphics card took the page down.
 */
const WORKER = `
var flat, pen, gl, program, picture, bytes, size = "", queue = [], polling = false;
function shader(type, text) {
  var made = gl.createShader(type);
  gl.shaderSource(made, "#version 300 es\\n" + text);
  gl.compileShader(made);
  gl.attachShader(program, made);
}
function start() {
  flat = new OffscreenCanvas(2, 2);
  pen = flat.getContext("2d", { alpha: false });
  gl = new OffscreenCanvas(1, 1).getContext("webgl2", { antialias: false });
  program = gl.createProgram();
  shader(gl.VERTEX_SHADER, "void main(){vec2 v[3]=vec2[](vec2(-1,-1),vec2(3,-1),vec2(-1,3));gl_Position=vec4(v[gl_VertexID],0,1);}");
  shader(gl.FRAGMENT_SHADER, [
    "precision highp float; precision highp int;",
    "uniform sampler2D picture; uniform ivec2 real; uniform ivec2 padded; out vec4 bytes;",
    "vec3 at(int x, int y, float middle) { return texture(picture, (vec2(x, y) + middle) / vec2(real)).rgb; }",
    "float part(vec3 c, float base, vec3 by) { return (base + dot(c, by)) / 255.0; }",
    "void main() {",
    "  ivec2 to = ivec2(gl_FragCoord.xy); int x = to.x * 4; vec4 four;",
    "  if (to.y < padded.y) {",
    "    for (int i = 0; i < 4; i++) four[i] = part(at(x + i, to.y, 0.5), 16.0, vec3(46.559, 156.629, 15.812));",
    "  } else {",
    "    int plane = padded.x * padded.y / 4, half_ = padded.x / 2;",
    "    int first = (to.y - padded.y) * padded.x + x; bool red = first >= plane; if (red) first -= plane;",
    "    for (int i = 0; i < 4; i++) {",
    "      vec3 c = at(((first + i) % half_) * 2, ((first + i) / half_) * 2, 1.0);",
    "      four[i] = part(c, 128.0, red ? vec3(112.0, -101.730, -10.270) : vec3(-25.664, -86.336, 112.0));",
    "    }",
    "  }",
    "  bytes = four;",
    "}"
  ].join("\\n"));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("program: " + gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  picture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
function resize(job) {
  if (!gl) start();
  flat.width = job.width;
  flat.height = job.height;
  pen.imageSmoothingQuality = "high";
  gl.uniform2i(gl.getUniformLocation(program, "real"), job.width, job.height);
  gl.uniform2i(gl.getUniformLocation(program, "padded"), job.stride, job.rows);
  if (bytes) gl.deleteTexture(bytes);
  bytes = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, bytes);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, job.stride / 4, job.rows * 1.5);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bytes, 0);
  gl.viewport(0, 0, job.stride / 4, job.rows * 1.5);
  gl.bindTexture(gl.TEXTURE_2D, picture);
}
function poll() {
  polling = false;
  try {
    while (queue.length) {
      if (gl.isContextLost()) throw new Error("context lost");
      var job = queue[0];
      if (gl.clientWaitSync(job.sync, 0, 0) === gl.TIMEOUT_EXPIRED) break;
      queue.shift();
      gl.deleteSync(job.sync);
      var out = new Uint8Array(job.bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
      gl.deleteBuffer(job.buffer);
      self.postMessage({ data: out.buffer }, [out.buffer]);
    }
  } catch (error) { return self.postMessage({ failed: String(error) }); }
  if (queue.length) { polling = true; setTimeout(poll, 1); }
}
self.onmessage = function (event) {
  var job = event.data, frame = job.frame;
  try {
    var wanted = job.width + "x" + job.height;
    // (what is in line has its own buffer: another size doesn't touch it)
    if (wanted !== size) { resize(job); size = wanted; }
    if (gl.isContextLost() || (pen.isContextLost && pen.isContextLost())) throw new Error("context lost");
    pen.drawImage(frame, 0, 0, job.width, job.height);
    frame.close();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    var length = job.stride * job.rows * 1.5, buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, length, gl.STREAM_READ);
    gl.readPixels(0, 0, job.stride / 4, job.rows * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    queue.push({ sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), buffer: buffer, bytes: length });
    gl.flush();
    if (!polling) { polling = true; setTimeout(poll, 1); }
  } catch (error) {
    frame.close();
    self.postMessage({ failed: String(error) });
  }
};
`;

type Waiting = {
  width: number;
  height: number;
  timestamp: number;
  at: number;
  /** Of another source by now: thrown away when it comes */
  stale?: boolean;
};

/** Brings frames from the graphics card to memory, several in line at once */
export class MemoryFrames {
  #worker: Worker;
  #waiting: Waiting[] = [];
  #closed = false;
  #waited = 0;
  #came = 0;

  /**
   * @param onFrame Each picture, in order (closed here afterwards)
   * @param onFail It can't be done here (no WebGL2, the card reset): it is
   * closed already
   */
  constructor(
    onFrame: (frame: VideoFrame) => void,
    onFail: (reason: string) => void,
  ) {
    const url = URL.createObjectURL(
      new Blob([WORKER], { type: "text/javascript" }),
    );
    this.#worker = new Worker(url);
    const fail = (reason: string) => {
      URL.revokeObjectURL(url);
      if (this.#closed) return;
      this.close();
      onFail(reason);
    };
    this.#worker.onerror = (event) => fail(event.message || "worker");
    this.#worker.onmessage = ({ data }) => {
      URL.revokeObjectURL(url);
      if (this.#closed) return;
      if (data.failed) return fail(data.failed);
      const { width, height, timestamp, at, stale } = this.#waiting.shift()!;
      if (stale) return;
      this.#waited += performance.now() - at;
      this.#came++;
      let frame: VideoFrame;
      try {
        frame = new VideoFrame(data.data as ArrayBuffer, {
          format: "I420",
          codedWidth: width,
          codedHeight: height,
          timestamp,
          layout: i420Layout(width, height).planes,
          colorSpace: {
            primaries: "bt709",
            transfer: "bt709",
            matrix: "bt709",
            fullRange: false,
          },
        });
      } catch (error) {
        return fail(String(error));
      }
      onFrame(frame);
      frame.close();
    };
  }

  /**
   * One more frame, at this size (even); it is taken over either way
   * @returns false when too many are in line and it was dropped
   */
  push(
    frame: VideoFrame,
    { width, height }: { width: number; height: number },
  ) {
    const inLine = this.#waiting.filter((one) => !one.stale).length;
    if (this.#closed || inLine >= MAX_WAITING) {
      frame.close();
      return false;
    }
    const { timestamp } = frame;
    const { stride, rows } = i420Layout(width, height);
    this.#worker.postMessage({ frame, width, height, stride, rows }, [frame]);
    this.#waiting.push({ width, height, timestamp, at: performance.now() });
    return true;
  }

  /** What is in line is of another picture: none of it comes out */
  forget() {
    for (const one of this.#waiting) one.stale = true;
  }

  /** Average wait of the frames since the last call, in ms (none: undefined) */
  takeWait() {
    const wait = this.#came ? this.#waited / this.#came : undefined;
    this.#waited = this.#came = 0;
    return wait;
  }

  close() {
    this.#closed = true;
    this.#waiting = [];
    this.#worker.terminate();
  }
}
