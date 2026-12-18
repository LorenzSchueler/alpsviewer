const austria = [9.5, 46.3, 17.2, 49.1];

// the styles of sport-log
const styles = {
  outdoor: "mapbox://styles/hi-ker/cm4pewm54007e01sacaks9r4z",
  satellite: "mapbox://styles/hi-ker/cm6dk2zkg004x01sg2hm36puk",
};

const elevation = {
  type: "raster-dem",
  tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
  encoding: "terrarium",
  tileSize: 512,
  // tiles beyond the resolution of the data are missing and replaced by their
  // parent tile
  maxzoom: 18,
};

const map = new mapboxgl.Map({
  container: "map",
  // the Habicht in the Stubai Alps, seen from the south; a closer start can
  // put the camera into the mountains before their elevation has loaded, and
  // mapbox-gl then moves the view
  center: [11.28963, 47.04384],
  zoom: 13,
  pitch: 60,
  bearing: 0,
  // mapbox-gl omits the attribution of a source that only the terrain uses
  customAttribution:
    '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
  style: styles.satellite,
});

// without visualizePitch, the compass resets the bearing but keeps the pitch
const navigation = new mapboxgl.NavigationControl();
// the zoom and compass buttons, followed by the switches
map.addControl({
  onAdd: () => {
    const box = navigation.onAdd(map);
    box.append(document.getElementById("switches").content);
    return box;
  },
  onRemove: () => navigation.onRemove(),
});
map.addControl(new mapboxgl.ScaleControl({ maxWidth: 200 }), "bottom-right");
// index.html shows it while the slope overlay is on
const legend = document.getElementById("legend");
map.addControl(
  { onAdd: () => legend, onRemove: () => legend.remove() },
  "top-left",
);

const satellite = document.getElementById("satellite");
const terrain = document.getElementById("terrain");

// the overlays of sport-log by the id of their switch, drawn on top of the map
// in this order; hidden layers load no tiles
const overlays = {
  hillshade: {
    id: "hillshade-layer",
    type: "hillshade",
    // its own source, since mapbox-gl lowers the resolution of a hillshade
    // that shares its source with the terrain
    source: elevation,
    layout: { visibility: "none" },
    paint: {
      "hillshade-shadow-color": "#404040",
      "hillshade-highlight-color": "#404040",
    },
  },
  slope: new SlopeLayer(elevation),
};

const updateTerrain = () => {
  const on = terrain.classList.contains("on");
  // tilting only in 3D; null is the default maximum
  map.setMaxPitch(on ? null : 0);
  // missing while a new style loads; style.load adds it and calls this again
  if (map.getSource("elevation")) {
    map.setTerrain(on ? { source: "elevation" } : null);
  }
};

const updateOverlays = () => {
  // as in updateTerrain
  if (!map.getSource("elevation")) return;
  for (const [name, layer] of Object.entries(overlays)) {
    const on = document.getElementById(name).classList.contains("on");
    map.setLayoutProperty(layer.id, "visibility", on ? "visible" : "none");
  }
};

// every style starts without the elevation data and with its own terrain
map.on("style.load", () => {
  map.addSource("elevation", elevation);
  updateTerrain();

  // the satellite style shows the orthophoto instead of the Mapbox imagery
  if (map.getLayer("satellite")) {
    map.addSource("orthophoto", {
      type: "raster",
      tiles: [
        "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg",
      ],
      // the tiles have 256 px; 128 loads them one zoom level deeper to match
      // the resolution of high density screens
      tileSize: devicePixelRatio > 1 ? 128 : 256,
      bounds: austria,
      maxzoom: 19,
      attribution:
        '<a href="https://www.basemap.at">Datenquelle: basemap.at</a>',
    });
    map.addLayer(
      { id: "orthophoto", type: "raster", source: "orthophoto" },
      "satellite",
    );
    map.removeLayer("satellite");
    // the dark background of the style lies right below the imagery and covers
    // the layers below it; white matches basemap.at outside of Austria
    map.setPaintProperty("background", "background-color", "white");
  }
  for (const layer of Object.values(overlays)) map.addLayer(layer);
  updateOverlays();
});

satellite.addEventListener("click", () => {
  const on = satellite.classList.toggle("on");
  satellite.title = on ? "Satellite" : "Outdoor";
  // without diff the new style fires style.load
  map.setStyle(on ? styles.satellite : styles.outdoor, { diff: false });
});

terrain.addEventListener("click", () => {
  const on = terrain.classList.toggle("on");
  terrain.textContent = on ? "3D" : "2D";
  updateTerrain();
  map.easeTo({ pitch: on ? 60 : 0 });
});

for (const name of Object.keys(overlays)) {
  const button = document.getElementById(name);
  button.addEventListener("click", () => {
    button.classList.toggle("on");
    updateOverlays();
  });
}
