
// Чтение KMZ и превращение в слой карты

function safeText(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));
}

function popupHtml(f) {
    const p = f.properties || {};
    let h = `<b>${safeText(p.name || p.title || 'Объект карты')}</b>`;

    if (p.description) {
        h += `<hr style="margin:6px 0">${p.description}`;
    }

    return h;
}

const featureOptions = {
    style: f => {
        const p = f.properties || {};

        return {
            color: p.stroke || '#ffcc33',
            weight: Number(p['stroke-width'] || 2),
            opacity: Number(p['stroke-opacity'] ?? 0.9),
            fillColor: p.fill || p.stroke || '#ffcc33',
            fillOpacity: Number(p['fill-opacity'] ?? 0.18)
        };
    },

    pointToLayer: (f, ll) =>
        L.circleMarker(ll, {
            radius: 5,
            color: '#fff',
            weight: 1,
            fillColor: '#e34b4b',
            fillOpacity: 0.95
        }),

    onEachFeature: (f, l) => l.bindPopup(popupHtml(f))
};

const cache = new Map();

async function loadLayer(file) {
    if (cache.has(file)) {
        return cache.get(file);
    }

    const response = await fetch(
    new URL('./js/' + encodeURIComponent(file), document.baseURI),
    { cache: 'no-store' }
);

    if (!response.ok) {
        throw new Error('Не найден файл KMZ: ' + file);
    }

    const zip = await JSZip.loadAsync(await response.arrayBuffer());

    const entry = zip.file(/\.kml$/i)[0];

    if (!entry) {
        throw new Error('В ' + file + ' нет KML');
    }

    const xml = new DOMParser().parseFromString(
        await entry.async('string'),
        'text/xml'
    );

    if (xml.querySelector('parsererror')) {
        throw new Error('Не удалось прочитать ' + file);
    }

    xml.querySelectorAll('ExtendedData').forEach(e => e.remove());
    const geojson = toGeoJSON.kml(xml);

    const layer = L.geoJSON(geojson, featureOptions);

    cache.set(file, layer);

    return layer;
}

