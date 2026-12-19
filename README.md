# Alps Viewer

A [Mapbox](https://docs.mapbox.com/mapbox-gl-js/) map of Austria with these custom parts:
- Satellite shows imagery of [basemap.at](https://www.basemap.at) in place of the Mapbox imagery, under the paths and labels of the style
- Outdoor shows a custom mapbox outdoor style
- 3D terrain of [Mapterhorn](https://mapterhorn.com)
- Hillshade overlay
- Slope overlay, computed on the GPU from the elevation of Mapterhorn
- Ski route overlay, the segments of the ski route network of ÖAV, DAV and AVS from [skitourenguru/Routes](https://github.com/skitourenguru/Routes)

## Development

1. Put a Mapbox access token into `token.js`:

    ```js
    mapboxgl.accessToken = "pk.…";
    ```

2. Serve the folder, for example with `python3 -m http.server`, and open http://localhost:8000.

## Deployment


In the settings of the repository:

1. Pages: set the source to GitHub Actions.
2. Secrets and variables → Actions → Variables: add `MAPBOX_ACCESS_TOKEN`

Each push to `main` deploys the page to GitHub Pages.
