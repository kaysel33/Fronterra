
const ProgressLayer = (() => {
    let hatchLayer = null;
    let enabled = false;
    let calculating = false;
    let lastOldFile = null;
    let lastNewFile = null;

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

    // Отбор полигонов по имени
    function isOccupied(feature) {
        const name = String(
            feature.properties?.name || ""
        ).trim().toLowerCase();

        return name.startsWith("оккупация");
    }

    function getOccupiedFeatures(data) {
        return (data.features || []).filter(feature =>
            feature.geometry &&
            ["Polygon", "MultiPolygon"].includes(
                feature.geometry.type
            ) &&
            isOccupied(feature)
        );
    }

    // Объединение полигонов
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
                    "Ошибка объединения полигона:",
                    e
                );
            }
        }

        return result;
    }

    // Расчёт новых территорий
    async function calculate(oldFile, newFile) {
        const [oldData, newData] = await Promise.all([
            loadKMZ(oldFile),
            loadKMZ(newFile)
        ]);

        const oldOccupied = unionFeatures(
            getOccupiedFeatures(oldData)
        );

        const newOccupied = unionFeatures(
            getOccupiedFeatures(newData)
        );

        console.log(
            "Старых полигонов:",
            getOccupiedFeatures(oldData).length
        );

        console.log(
            "Новых полигонов:",
            getOccupiedFeatures(newData).length
        );

        if (!newOccupied) return null;
        if (!oldOccupied) return newOccupied;

        return turf.difference(
            turf.featureCollection([
                newOccupied,
                oldOccupied
            ])
        );
    }

    // Обновление штриховки
    async function update(oldFile, newFile) {
        lastOldFile = oldFile;
        lastNewFile = newFile;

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

            if (!progress || !progress.geometry) {
                console.warn(
                    "Новые территории не найдены"
                );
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
                "Ошибка штриховки продвижений:",
                e
            );
        } finally {
            calculating = false;
        }
    }

    // Переключатель слоя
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


