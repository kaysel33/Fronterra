// Переключатель дат
(async function(){
  const $=id=>document.getElementById(id);
  const status=$('status'), select=$('date'), slider=$('slider');
  const objects=L.layerGroup().addTo(map);
  L.control.layers({'Спутник':satellite,'Карта':streets},
    {'Границы стран и областей':borders,'Названия населённых пунктов':placeLabels,'Основные объекты':objects},
    {collapsed:true}).addTo(map);

  const label=file=>file.replace(/\.kmz$/i,'');
  const sortKey=file=>label(file).split('.').reverse().join('');
  let files=[], current=0, request=0, fitted=false;

  async function show(index){
    current=Math.max(0,Math.min(files.length-1,index));
    select.value=slider.value=current;
    $('prev').disabled=current===0;
    $('next').disabled=current===files.length-1;
    const id=++request;
    status.textContent='Загрузка '+label(files[current])+'…';
    try{
      const layer=await loadLayer(files[current]);
      if(id!==request)return; // уже выбрана другая дата
      map.closePopup();
      objects.clearLayers().addLayer(layer);
      if(!fitted&&layer.getLayers().length){map.fitBounds(layer.getBounds(),{padding:[25,25],maxZoom:13});fitted=true;}
      status.textContent=label(files[current])+': объектов '+layer.getLayers().length;
    }catch(e){
      if(id!==request)return;
      objects.clearLayers();
      status.textContent='Ошибка: '+e.message;console.error(e);
    }
  }

  try{
    const response=await fetch('data/index.json',{cache:'no-cache'});
    if(!response.ok)throw new Error('нет data/index.json');
    files=(await response.json()).sort((a,b)=>sortKey(a).localeCompare(sortKey(b)));
    if(!files.length)throw new Error('в папке data нет файлов KMZ');
  }catch(e){
    status.textContent=location.protocol==='file:'?'Запустите проект через start.bat или python start.py':'Ошибка: '+e.message;
    return;
  }
  files.forEach((f,i)=>select.add(new Option(label(f),i)));
  slider.max=files.length-1;
  select.onchange=()=>show(Number(select.value));
  slider.oninput=()=>show(Number(slider.value));
  $('prev').onclick=()=>show(current-1);
  $('next').onclick=()=>show(current+1);
  show(files.length-1); // сразу самая свежая дата
})();
