// A mapbox-gl custom layer that computes the slope from the Terrarium tiles of
// a raster-dem source on the GPU and colors it in the classes of the legend in
// index.html. With terrain, mapbox-gl drapes it onto the terrain tile by tile.
class SlopeLayer {
  id = "slope-layer";
  type = "custom";
  // renderToTile gets the tile ids within the world that the tile URLs use
  wrapTileId = true;
  // the elevation tiles by "z/x/y", from the least to the most recently used:
  // {} while loading, then { image, texture } or { missing: true }
  tiles = new Map();
  // whether tiles have arrived since the last frame
  changed = false;

  constructor(elevation) {
    this.url = elevation.tiles[0];
    this.maxzoom = elevation.maxzoom;
  }

  onAdd(map, gl) {
    this.map = map;
    this.gl = gl;
    // every style adds the layer again to the same gl context
    if (this.program) return;
    this.program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexShader],
      [gl.FRAGMENT_SHADER, fragmentShader],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader));
      }
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    this.uniforms = {};
    for (const name of ["u_matrix", "u_part", "u_y", "u_tile"]) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }
    // the vertex shader makes the corners of a tile without any attributes
    this.vertexArray = gl.createVertexArray();
  }

  // without terrain: the tiles in view
  render(gl, matrix) {
    const z = Math.min(Math.round(this.map.getZoom()), this.maxzoom);
    const n = 2 ** z;
    const bounds = this.map.getBounds();
    const nw = mapboxgl.MercatorCoordinate.fromLngLat(bounds.getNorthWest());
    const se = mapboxgl.MercatorCoordinate.fromLngLat(bounds.getSouthEast());
    const m = matrix;
    for (let x = Math.floor(nw.x * n); x < se.x * n; x++) {
      const yEnd = Math.min(se.y * n, n);
      for (let y = Math.max(Math.floor(nw.y * n), 0); y < yEnd; y++) {
        // m * translate(x / n, y / n) * scale(1 / n), computed in float64 since
        // float32 mercator coordinates are too coarse at high zooms
        // prettier-ignore
        const tile = [
          m[0] / n, m[1] / n, m[2] / n, m[3] / n,
          m[4] / n, m[5] / n, m[6] / n, m[7] / n,
          m[8], m[9], m[10], m[11],
          (m[0] * x + m[4] * y) / n + m[12], (m[1] * x + m[5] * y) / n + m[13],
          (m[2] * x + m[6] * y) / n + m[14], (m[3] * x + m[7] * y) / n + m[15],
        ];
        this.draw(gl, tile, z, x, y);
      }
    }
  }

  // with terrain: into the texture of a terrain tile, whose top is at y = -1
  renderToTile(gl, { z, x, y }) {
    this.draw(gl, [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, -1, -1, 0, 1], z, x, y);
  }

  shouldRerenderTiles() {
    const changed = this.changed;
    this.changed = false;
    return changed;
  }

  // draws tile z/x/y with matrix, which maps the tile to [0, 1]²
  draw(gl, matrix, z, x, y) {
    // the slope of coarser elevation tiles is too flat to be useful
    if (z < 10) return;
    const found = this.find(z, x, y);
    if (!found) return;
    const { tile, dz } = found;
    if (!tile.texture) {
      tile.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tile.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      // prettier-ignore
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, tile.image);
      tile.image.close();
    }
    const n = 2 ** dz;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vertexArray);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tile.texture);
    gl.uniformMatrix4fv(this.uniforms.u_matrix, false, matrix);
    gl.uniform3f(this.uniforms.u_part, (x % n) / n, (y % n) / n, 1 / n);
    gl.uniform2f(this.uniforms.u_y, y / 2 ** z, 1 / 2 ** z);
    gl.uniform1f(this.uniforms.u_tile, 40075016.686 / 2 ** (z - dz));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  // the loaded elevation tile that covers tile z/x/y with the most detail, and
  // the number of zoom levels between them
  find(z, x, y) {
    let load = true;
    for (let dz = Math.max(z - this.maxzoom, 0); dz <= z; dz++) {
      const key = `${z - dz}/${x >> dz}/${y >> dz}`;
      let tile = this.tiles.get(key);
      if (tile) {
        this.tiles.delete(key);
        this.tiles.set(key, tile);
      } else if (load) {
        tile = this.load(key);
      }
      if (tile?.image) return { tile, dz };
      // a parent stands in for a missing tile, and for a loading tile only
      // while it is there already
      load = tile?.missing ?? false;
    }
  }

  load(key) {
    const tile = {};
    this.tiles.set(key, tile);
    const [z, x, y] = key.split("/");
    fetch(this.url.replace("{z}", z).replace("{x}", x).replace("{y}", y))
      .then((response) => response.ok && response.blob())
      .then(
        (blob) =>
          blob &&
          // the raw bytes, since they encode the elevation
          createImageBitmap(blob, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none",
          }),
      )
      .catch(() => null)
      .then((image) => {
        if (image) tile.image = image;
        else tile.missing = true;
        this.changed = true;
        this.map.triggerRepaint();
      });
    // 1 MB of GPU memory per tile
    for (const [oldKey, old] of this.tiles) {
      if (this.tiles.size <= 300) break;
      if (old.texture) this.gl.deleteTexture(old.texture);
      else old.image?.close();
      this.tiles.delete(oldKey);
    }
    return tile;
  }
}

const vertexShader = `#version 300 es
uniform mat4 u_matrix;
out vec2 v_pos;

void main() {
  // the corners of the tile as a triangle strip
  v_pos = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = u_matrix * vec4(v_pos, 0.0, 1.0);
}`;

const fragmentShader = `#version 300 es
precision highp float;
uniform sampler2D u_dem;
// the part of the elevation tile that this tile covers: its offset and size
uniform vec3 u_part;
// the mercator y of the top of this tile and its height
uniform vec2 u_y;
// the width of the elevation tile in meters at the equator
uniform float u_tile;
in vec2 v_pos;
out vec4 color;

// Terrarium without its offset, which cancels out in differences
float elevation(ivec2 p) {
  vec3 c = texelFetch(u_dem, p, 0).rgb * 255.0;
  return c.r * 256.0 + c.g + c.b / 256.0;
}

void main() {
  ivec2 size = textureSize(u_dem, 0);
  ivec2 p = min(ivec2((u_part.xy + v_pos * u_part.z) * vec2(size)), size - 1);
  // central differences, one-sided at the edges of the elevation tile
  ivec2 lo = max(p - 1, 0);
  ivec2 hi = min(p + 1, size - 1);
  vec2 gradient = vec2(
    elevation(ivec2(hi.x, p.y)) - elevation(ivec2(lo.x, p.y)),
    elevation(ivec2(p.x, hi.y)) - elevation(ivec2(p.x, lo.y))
  ) / vec2(hi - lo);
  // a pixel shrinks with the cosine of the latitude, which is 1 / cosh of the
  // mercator y in radians
  float y = 3.14159265 * (1.0 - 2.0 * (u_y.x + v_pos.y * u_y.y));
  float pixel = u_tile / float(size.x) / cosh(y);
  float slope = degrees(atan(length(gradient) / pixel));
  vec3 rgb = slope >= 45.0 ? vec3(173, 7, 255)
    : slope >= 40.0 ? vec3(255, 0, 0)
    : slope >= 35.0 ? vec3(255, 159, 0)
    : vec3(255, 241, 0);
  float alpha = slope >= 30.0 ? 0.4 : 0.0;
  color = vec4(rgb / 255.0 * alpha, alpha);
}`;
