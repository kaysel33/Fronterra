
const ProgressLayer = (() => {
    let hatchLayer = null;
    let enabled = false;
    let calculating = false;
    let lastOldFile = null;
    let lastNewFile = null;
    let calculationId = 0;

    const pattern = new L.StripePattern({
        weight: 3,
        spaceWeight: 5,
        color: "#ff2525",
        opacity: 0.9,
        angle: 45
    });

    pattern.addTo(map);

    async function loadKMZ(filename) {
        const response = await fetch(
            new URL(
                './js/' + encodeURIComponent(filename),
                document.baseURI
            ),
            { cache: 'no-store' }
        );

        if (!response.ok) {
            throw new Error(`Не удалось загрузить ${filename}`);
        }

        const zip = await JSZip.loadAsync(
            await response.arrayBuffer()
        );

        const kmlFile = Object.values(zip.files)
            .find(file => /\.kml$/i.test(file.name));

        if (!kmlFile) {
            throw new Error("В KMZ отсутствует KML");
        }

        const kml = new DOMParser().parseFromString(
            await kmlFile.async("text"),
            "text/xml"
        );

        if (kml.querySelector("parsererror")) {
            throw new Error("Ошибка чтения KML: " + filename);
        }

        return toGeoJSON.kml(kml);
    }

    // Выбираем только полигоны с именем, начинающимся на «Оккупация»
    function getOccupiedFeatures(data) {
        return (data.features || []).filter(feature => {
            const name = String(
                feature.properties?.name || ""
            ).trim().toLowerCase();

            return (
                name.startsWith("оккупация") &&
                feature.geometry &&
                (
                    feature.geometry.type === "Polygon" ||
                    feature.geometry.type === "MultiPolygon"
                )
            );
        });
    }

    // Объединяем геометрию всех выбранных полигонов
    function unionFeatures(features) {
        if (!features.length) return null;

        let result = features[0];

        for (let i = 1; i < features.length; i++) {
            try {
                result = turf.union(
                    turf.featureCollection([
                        result,
                        features[i]
                    ])
                );
            } catch (e) {
                console.warn(
                    "Не удалось объединить полигон:",
                    e
                );
            }
        }

        return result;
    }

    // Новая геометрия минус старая
    async function calculate(oldFile, newFile) {
        const [oldData, newData] = await Promise.all([
            loadKMZ(oldFile),
            loadKMZ(newFile)
        ]);

        const oldFeatures = getOccupiedFeatures(oldData);
        const newFeatures = getOccupiedFeatures(newData);

        console.log("Старые полигоны:", oldFeatures.length);
        console.log("Новые полигоны:", newFeatures.length);

        const oldGeometry = unionFeatures(oldFeatures);
        const newGeometry = unionFeatures(newFeatures);

        if (!newGeometry) return null;

        if (!oldGeometry) {
            return newGeometry;
        }

        return turf.difference(
            turf.featureCollection([
                newGeometry,
                oldGeometry
            ])
        );
    }

    async function update(oldFile, newFile) {
        lastOldFile = oldFile;
        lastNewFile = newFile;

        const id = ++calculationId;
        calculating = true;

        if (hatchLayer) {
            map.removeLayer(hatchLayer);
            hatchLayer = null;
        }

        try {
            const progress = await calculate(
                oldFile,
                newFile
            );

            if (id !== calculationId) return;

            if (!progress || !progress.geometry) {
                console.warn("Новых территорий не найдено.");
                return;
            }

            hatchLayer = L.geoJSON(progress, {
                style: {
                    fillPattern: pattern,
                    fillOpacity: 0.8,
                    color: "#ff2525",
                    weight: 0.5,
                    opacity: 0.8
                }
            });

            if (enabled) {
                hatchLayer.addTo(map);
            }

        } catch (e) {
            console.error(
                "Ошибка расчёта продвижений:",
                e
            );
        } finally {
            if (id === calculationId) {
                calculating = false;
            }
        }
    }

    function toggle() {
        enabled = !enabled;

        if (!enabled) {
            if (hatchLayer) {
                map.removeLayer(hatchLayer);
            }

            return enabled;
        }

        if (hatchLayer) {
            hatchLayer.addTo(map);
        } else if (
            lastOldFile &&
            lastNewFile &&
            !calculating
        ) {
            update(lastOldFile, lastNewFile);
        } else if (!lastOldFile || !lastNewFile) {
            console.warn(
                "Сначала выбери дату, для которой есть предыдущая дата."
            );
        }

        return enabled;
    }

    return {
        update,
        toggle
    };
})();

window.ProgressLayer = ProgressLayer;
