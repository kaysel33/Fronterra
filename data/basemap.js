// Карта, подложки, границы и подписи
const map=L.map('map',{preferCanvas:true,zoomControl:false}).setView([48,67],5);
const zoomIcon=d=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
L.control.zoom({position:'bottomright',zoomInText:zoomIcon('M5 12h14M12 5v14'),zoomOutText:zoomIcon('M5 12h14'),zoomInTitle:'Приблизить',zoomOutTitle:'Отдалить'}).addTo(map);
const satellite=L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{attribution:'Tiles © Esri'});
const streets=L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png?key=cb1_5z5u_1_a2b6b9e8d4899423416cd12a',{subdomains:'abcd',attribution:'© OpenStreetMap contributors © CARTO'});

// Векторные слои: границы стран и подписи (Roboto)
map.createPane('borders').style.zIndex=340;
map.createPane('labels').style.zIndex=350;
map.getPane('borders').style.pointerEvents=map.getPane('labels').style.pointerEvents='none';
// В стиле намеренно нет "glyphs": тогда MapLibre рисует текст веб-шрифтом страницы
function vectorLayer(pane,layers){return L.maplibreGL({pane,interactive:false,attribution:'OpenFreeMap © OpenMapTiles © OpenStreetMap',style:{version:8,sources:{omt:{type:'vector',url:'https://tiles.openfreemap.org/planet'}},layers}});}

const country=['all',['==',['get','admin_level'],2],['!=',['get','maritime'],1]];
const line=(id,disputed,color,width,extra={})=>({id,type:'line',source:'omt','source-layer':'boundary',filter:[...country,[disputed?'==':'!=',['get','disputed'],1]],layout:{'line-join':'round'},paint:{'line-color':color,'line-width':width,...extra}});
const dash={'line-dasharray':[3,2]};
const borders=vectorLayer('borders',[
 {id:'region-casing',type:'line',source:'omt','source-layer':'boundary',minzoom:4,filter:['all',['==',['get','admin_level'],4],['!=',['get','maritime'],1]],paint:{'line-color':'rgba(0,0,0,.6)','line-width':2.4,'line-dasharray':[4,3]}},
 {id:'region',type:'line',source:'omt','source-layer':'boundary',minzoom:4,filter:['all',['==',['get','admin_level'],4],['!=',['get','maritime'],1]],paint:{'line-color':'#ffffff','line-width':1,'line-dasharray':[4,3]}},
 line('casing',false,'rgba(0,0,0,.55)',['interpolate',['linear'],['zoom'],3,2.5,10,5]),
 line('border',false,'#ffffff',['interpolate',['linear'],['zoom'],3,1,10,2.5]),
 line('casing-disputed',true,'rgba(0,0,0,.55)',3,dash),
 line('border-disputed',true,'#ffffff',1.2,dash)
]);

const label=(id,classes,minzoom,weight,size)=>({id,type:'symbol',source:'omt','source-layer':'place',minzoom,filter:['match',['get','class'],classes,true,false],
 layout:{'text-field':['coalesce',['get','name:ru'],['get','name']],'text-font':[weight],'text-size':size,'symbol-sort-key':['coalesce',['get','rank'],99]},
 paint:{'text-color':'#ffffff','text-halo-color':'#000000','text-halo-width':1}});
const placeLayers=[
 label('village',['village','hamlet'],10,'Roboto Regular',12),
 label('town',['town'],7,'Roboto Regular',13),
 label('city',['city'],3,'Roboto Medium',['interpolate',['linear'],['zoom'],3,12,10,18])
];
const placeLabels=vectorLayer('labels',placeLayers);

satellite.addTo(map);borders.addTo(map);
// Подписи добавляем после загрузки Roboto, иначе останется запасной шрифт
Promise.all(['400','500'].map(w=>document.fonts.load(w+' 16px Roboto','АаAa'))).catch(()=>{}).finally(()=>{placeLabels.addTo(map);
 // Если подписи не загрузятся, причина появится в строке состояния
 placeLabels.getMaplibreMap().on('error',e=>{document.getElementById('status').textContent='Ошибка подписей: '+(e.error&&e.error.message||'неизвестная');console.error(e.error);});
});
