
const ProgressLayer = (() => {
    let hatchLayer = null;
    let enabled = false;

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
            new URL('./js/' + encodeURIComponent(filename), document.baseURI),
            { cache: 'no-store' }
        );

        if (!response.ok) {
            throw new Error(`Не удалось загрузить ${filename}`);
        }

        const zip = await JSZip.loadAsync(await response.arrayBuffer());

        const kmlFile = Object.values(zip.files)
            .find(file => /\.kml$/i.test(file.name));

        if (!kmlFile) {
            throw new Error("В KMZ отсутствует KML");
        }

        const kml = new DOMParser().parseFromString(
            await kmlFile.async("text"),
            "text/xml"
        );

        return toGeoJSON.kml(kml);
    }

    function isRed(feature) {
        const p = feature.properties || {};
        const values = Object.values(p).join(" ").toLowerCase();

        return (
            values.includes("red") ||
            values.includes("#ff0000") ||
            values.includes("#ff2525") ||
            values.includes("красн")
        );
    }

    function getRedFeatures(data) {
        return data.features.filter(
            feature =>
                feature.geometry &&
                (feature.geometry.type === "Polygon" ||
                 feature.geometry.type === "MultiPolygon") &&
                isRed(feature)
        );
    }

    function unionFeatures(features) {
        if (!features.length) return null;

        let result = features[0];

        for (let i = 1; i < features.length; i++) {
            try {
                result = turf.union(
                    turf.featureCollection([result, features[i]])
                );
            } catch (e) {
                console.warn("Ошибка объединения полигона", e);
            }
        }

        return result;
    }

    async function calculate(oldFile, newFile) {
        const [oldData, newData] = await Promise.all([
            loadKMZ(oldFile),
            loadKMZ(newFile)
        ]);

        const oldRed = unionFeatures(getRedFeatures(oldData));
        const newRed = unionFeatures(getRedFeatures(newData));

        if (!newRed) return null;
        if (!oldRed) return newRed;

        return turf.difference(
            turf.featureCollection([newRed, oldRed])
        );
    }

    async function update(oldFile, newFile) {
        if (hatchLayer) {
            map.removeLayer(hatchLayer);
            hatchLayer = null;
        }

        try {
            const progress = await calculate(oldFile, newFile);

            if (!progress) return;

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
            console.error("Ошибка штриховки продвижений:", e);
        }
    }

    function toggle() {
    enabled = !enabled;

    if (enabled && !hatchLayer) {
        console.warn("Штриховка ещё не рассчитана. Выбери дату ещё раз.");
        return enabled;
    }

    if (hatchLayer) {
        if (enabled) {
            hatchLayer.addTo(map);
        } else {
            map.removeLayer(hatchLayer);
        }
    }

    return enabled;
}

    return { update, toggle };
    })();

window.ProgressLayer = ProgressLayer;
