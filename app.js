const CONFIG=window.ROLEPLAY_MUSIC_CONFIG||{},sb=window.supabase,$=id=>document.getElementById(id),audio=$('audio-player');
let db=null,session=null,profile=null,songs=[],campaigns=[],currentIndex=-1,currentCampaignFilter=null,lyricLines=[],timedLyrics=[];
const localVolume=Number(localStorage.getItem('roleplay_music_volume')??'0.8');
function toast(m,e=false){const x=$('toast');x.textContent=m;x.classList.remove('hidden','error');if(e)x.classList.add('error');clearTimeout(toast.t);toast.t=setTimeout(()=>x.classList.add('hidden'),4500);}
function stopLyricPreview(){const preview=$('lyric-preview');if(!preview)return;preview.pause();try{preview.currentTime=0;}catch(_){}preview.removeAttribute('src');preview.load();if(previewObjectUrl){URL.revokeObjectURL(previewObjectUrl);previewObjectUrl=null;}}
function showView(v){if(v!=='upload')stopLyricPreview();['library','campaigns','rooms','upload','profile','admin'].forEach(x=>$(x+'-view').classList.toggle('hidden',x!==v));document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===v));$('page-title').textContent=({library:'Biblioteca musical',campaigns:'Campañas',rooms:'Salas de escucha',upload:'Añadir canción',profile:'Mi perfil',admin:'Administración'})[v];}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{currentCampaignFilter=null;showView(b.dataset.view);if(b.dataset.view==='library')renderSongs();});
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>showView(b.dataset.go));
function setConnection(ok,label){$('connection-dot').classList.toggle('offline',!ok);$('connection-label').textContent=label;}
function updateIdentity(){const yes=!!session;$('identity-panel').classList.toggle('hidden',yes);$('app-content').classList.toggle('hidden',!yes);$('user-chip').textContent=yes?(profile?.username||'Aventurero')+(profile?.role==='admin'?' · Admin':''):'Invitado';$('profile-name').value=profile?.username||'';$('profile-role').textContent=profile?.role==='admin'?'Administrador':'Miembro';}
async function ensureIdentity(){const {data:{session:s},error}=await db.auth.getSession();if(error)throw error;if(s){session=s;return;}const {data,error:e}=await db.auth.signInAnonymously();if(e)throw e;session=data.session;}
async function loadProfile(){const {data,error}=await db.from('profiles').select('id,username,role').eq('id',session.user.id).maybeSingle();if(error)throw error;if(!data){const {data:d,error:e}=await db.from('profiles').insert({id:session.user.id,username:localStorage.getItem('roleplay_music_username')||'Aventurero'}).select().single();if(e)throw e;profile=d;}else profile=data;localStorage.setItem('roleplay_music_username',profile.username);}
$('identity-form').onsubmit=async e=>{e.preventDefault();const name=$('first-name').value.trim();if(name.length<2||name.length>30)return toast('El nombre debe tener entre 2 y 30 caracteres.',true);$('enter-button').disabled=true;try{localStorage.setItem('roleplay_music_username',name);await ensureIdentity();await loadProfile();if(profile.username==='Aventurero'){const {data,error}=await db.from('profiles').update({username:name}).eq('id',session.user.id).select().single();if(!error)profile=data;}updateIdentity();await loadAll();toast(`¡Bienvenido, ${profile.username}!`);}catch(err){toast(err.message,true);}finally{$('enter-button').disabled=false;}};
$('profile-form').onsubmit=async e=>{e.preventDefault();const username=$('profile-name').value.trim();if(username.length<2||username.length>30)return toast('El nombre debe tener entre 2 y 30 caracteres.',true);$('save-profile').disabled=true;try{const {data,error}=await db.from('profiles').update({username}).eq('id',session.user.id).select().single();if(error)throw error;profile=data;localStorage.setItem('roleplay_music_username',username);updateIdentity();toast('Nombre actualizado.');}catch(err){toast(err.message,true);}finally{$('save-profile').disabled=false;}};
const signedUrlCache = new Map();
const signedUrlPending = new Map();

const SIGNED_URL_CACHE_MAX = 300;
const SIGNED_URL_CACHE_TTL = 55 * 60 * 1000;

async function signedUrl(bucket, path) {
  if (!path) return '';

  const key = `${bucket}:${path}`;
  const now = Date.now();

  // 1. Reutilizar una URL almacenada
  const cached = signedUrlCache.get(key);

  if (cached && cached.expires > now) {
    // La ponemos al final para mantener el orden LRU
    signedUrlCache.delete(key);
    signedUrlCache.set(key, cached);
    return cached.url;
  }

  if (cached) {
    signedUrlCache.delete(key);
  }

  // 2. Si ya se está solicitando esta URL, reutilizar la petición
  if (signedUrlPending.has(key)) {
    return signedUrlPending.get(key);
  }

  // 3. Crear la petición únicamente si hace falta
  const request = (async () => {
    const { data, error } = await db.storage
      .from(bucket)
      .createSignedUrl(path, 3600);

    if (error) throw error;

    // Guardar en caché
    signedUrlCache.set(key, {
      url: data.signedUrl,
      expires: Date.now() + SIGNED_URL_CACHE_TTL
    });

    // Limitar el tamaño de la caché
    while (signedUrlCache.size > SIGNED_URL_CACHE_MAX) {
      const oldestKey = signedUrlCache.keys().next().value;
      signedUrlCache.delete(oldestKey);
    }

    return data.signedUrl;
  })();

  signedUrlPending.set(key, request);

  try {
    return await request;
  } finally {
    signedUrlPending.delete(key);
  }
}
function safeDownloadName(value){return String(value||'cancion').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9 _.-]/g,'').trim().replace(/[ .]+/g,'_').slice(0,90)||'cancion';}
async function downloadSong(song,button){
 if(!song?.audio_path)return toast('No se encuentra el archivo de audio.',true);
 const original=button?.textContent;
 if(button){button.disabled=true;button.textContent='Preparando…';}
 try{
   const ext=(String(song.audio_path).split('.').pop()||'mp3').split('?')[0].replace(/[^a-zA-Z0-9]/g,'')||'mp3';
   const filename=`${safeDownloadName(song.title)}${song.artist?' - '+safeDownloadName(song.artist):''}.${ext}`;
   const {data,error}=await db.storage.from('roleplay-audio').createSignedUrl(song.audio_path,120,{download:filename});
   if(error)throw error;
   const response=await fetch(data.signedUrl);
   if(!response.ok)throw new Error('No se pudo descargar el audio. Inténtalo de nuevo.');
   const blob=await response.blob();
   const objectUrl=URL.createObjectURL(blob);
   const link=document.createElement('a');link.href=objectUrl;link.download=filename;link.style.display='none';document.body.appendChild(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
   toast('Descarga iniciada.');
 }catch(err){console.error('Download failed',err);toast(err.message||'No se pudo descargar la canción.',true);}
 finally{if(button){button.disabled=false;button.textContent=original||'↓ Descargar';}}
}

async function loadAll(){await Promise.all([refreshCampaigns(),refreshSongs()]);}
async function refreshCampaigns(){

  const {data,error}=await db.from('campaigns')
    .select('id,name,description,cover_path,created_by,created_at')
    .order('name');

  if(error)throw error;

  campaigns=(data||[]).map(c=>({
    ...c,
    coverUrl:''
  }));

  renderCampaigns();
  populateCampaignSelect();
}
async function refreshSongs(){
  const {data,error}=await db.from('songs')
    .select('id,title,artist,campaign,campaign_id,description,audio_path,cover_path,created_by,created_at')
    .order('created_at',{ascending:false});

  if(error)throw error;

  songs = (data || []).map(s => ({
  ...s,
  lyrics: null,
  lyrics_timed: null,
  lyricsLoaded: false,
  audioUrl: '',
  coverUrl: ''
}));

renderSongs();
}
function renderSongs(){const list=currentCampaignFilter?songs.filter(s=>s.campaign_id===currentCampaignFilter):songs;$('library-heading').textContent=currentCampaignFilter?(campaigns.find(c=>c.id===currentCampaignFilter)?.name||'Campaña'):'Biblioteca general';$('song-count').textContent=`${list.length} ${list.length===1?'canción':'canciones'}`;const grid=$('song-grid');grid.innerHTML='';if(!list.length){grid.innerHTML=`<div class="empty-state"><div class="empty-icon">♫</div><h3>${currentCampaignFilter?'Esta campaña aún no tiene música':'Todavía no hay canciones'}</h3><p>${currentCampaignFilter?'Añadid canciones a esta campaña desde el formulario de subida.':'Las canciones de todas las campañas aparecerán aquí.'}</p><button class="secondary-button" id="empty-add">＋ Añadir canción</button></div>`;$('empty-add').onclick=()=>showView('upload');return;}list.forEach(song=>{const i=songs.findIndex(s=>s.id===song.id),card=document.createElement('article');card.className='song-card';const cover=document.createElement('div');cover.className='song-cover';if(song.coverUrl){cover.style.backgroundImage=`url("${song.coverUrl}")`;cover.style.backgroundSize='cover';cover.textContent='';}else cover.textContent='♫';const h=document.createElement('h3');h.textContent=song.title;const p=document.createElement('p');p.textContent=[song.artist,campaigns.find(c=>c.id===song.campaign_id)?.name].filter(Boolean).join(' · ')||song.description||'Canción de rol';const actions=document.createElement('div');actions.className='song-card-actions';const play=document.createElement('button');play.className='primary-button';play.textContent='▶ Escuchar';play.onclick=ev=>{ev.stopPropagation();playSong(i);};const add=document.createElement('button');add.className='secondary-button';add.textContent='＋ Cola';add.onclick=ev=>{ev.stopPropagation();queueAdd(song.id);};actions.append(play,add);card.append(cover,h,p,actions);card.onclick=()=>{playSong(i);};if(profile?.role==='admin'){const del=document.createElement('button');del.className='card-delete';del.textContent='Eliminar';del.onclick=async ev=>{ev.stopPropagation();await deleteSong(song);};card.append(del);}grid.append(card);});}
function renderCampaigns(){const grid=$('campaign-grid');grid.innerHTML='';campaigns.forEach(c=>{const card=document.createElement('article');card.className='campaign-card';const art=document.createElement('div');art.className='campaign-cover';if(c.coverUrl){art.style.backgroundImage=`url("${c.coverUrl}")`;art.style.backgroundSize='cover';}else art.textContent='▣';const h=document.createElement('h3');h.textContent=c.name;const p=document.createElement('p');p.textContent=c.description||`${songs.filter(s=>s.campaign_id===c.id).length} canciones`;const b=document.createElement('button');b.className='secondary-button';b.textContent='Abrir campaña';b.onclick=()=>{currentCampaignFilter=c.id;showView('library');renderSongs();};card.append(art,h,p,b);grid.append(card);});if(!campaigns.length)grid.innerHTML='<div class="empty-state"><div class="empty-icon">▣</div><h3>Todavía no hay campañas</h3><p>Cread una carpeta para reunir la música de cada aventura.</p></div>';}
function populateCampaignSelect(){const select=$('song-campaign-id');const selected=select.value;select.innerHTML='<option value="">Sin campaña</option>'+campaigns.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');if(campaigns.some(c=>c.id===selected))select.value=selected;}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
$('show-campaign-form').onclick=()=>$('campaign-form').classList.toggle('hidden');
$('campaign-form').onsubmit=async e=>{e.preventDefault();const name=$('campaign-name').value.trim(),file=$('campaign-cover').files[0];if(!name)return;let coverPath=null;const id=crypto.randomUUID();try{if(file){if(file.size>10*1024*1024)throw Error('La portada no puede superar 10 MB.');coverPath=`${session.user.id}/campaign-${id}.${file.name.split('.').pop().toLowerCase()}`;const {error}=await db.storage.from('roleplay-covers').upload(coverPath,file,{contentType:file.type});if(error)throw error;}const {error}=await db.from('campaigns').insert({name,description:$('campaign-description').value.trim()||null,cover_path:coverPath,created_by:session.user.id});if(error)throw error;e.target.reset();e.target.classList.add('hidden');await refreshCampaigns();toast('Campaña creada.');}catch(err){if(coverPath)await db.storage.from('roleplay-covers').remove([coverPath]);toast(err.message,true);}};
let previewObjectUrl=null;
$('convert-lyrics').onclick=()=>{const raw=$('lyrics-raw').value.trim();if(!raw)return toast('Pega primero la letra que quieres transformar.',true);const prepared=raw.replace(/\r/g,'').replace(/[ \t]+/g,' ').replace(/([.!?…])\s+/g,'$1\n').split('\n').map(line=>line.trim()).filter(Boolean).join('\n');$('song-lyrics').value=prepared;$('song-lyrics').dispatchEvent(new Event('input',{bubbles:true}));toast(`Letra preparada: ${prepared.split('\n').length} frases.`);};
$('song-audio').onchange=()=>{const f=$('song-audio').files[0];stopLyricPreview();if(!f)return;previewObjectUrl=URL.createObjectURL(f);$('lyric-preview').src=previewObjectUrl;lyricLines=$('song-lyrics').value.split('\n').map(x=>x.trim()).filter(Boolean);timedLyrics=[];renderTimingList();};
$('song-lyrics').oninput=()=>{lyricLines=$('song-lyrics').value.split('\n').map(x=>x.trim()).filter(Boolean);timedLyrics=timedLyrics.filter(x=>lyricLines.includes(x.text));renderTimingList();};
$('mark-lyric').onclick=()=>{lyricLines=$('song-lyrics').value.split('\n').map(x=>x.trim()).filter(Boolean);const next=lyricLines[timedLyrics.length];if(!next)return toast('No quedan líneas por marcar.');const t=$('lyric-preview').currentTime;if(timedLyrics.length&&t<=timedLyrics[timedLyrics.length-1].time)return toast('Avanza un poco la canción antes de marcar la siguiente línea.',true);timedLyrics.push({time:Number(t.toFixed(2)),text:next});renderTimingList();};
$('reset-lyric-times').onclick=()=>{timedLyrics=[];renderTimingList();};
function renderTimingList(){$('lyric-timing-list').innerHTML=timedLyrics.length?timedLyrics.map((l,i)=>`<div><span>${fmt(l.time)}</span><span>${escapeHtml(l.text)}</span><button type="button" data-remove-line="${i}">×</button></div>`).join(''):'Aún no hay líneas marcadas.';document.querySelectorAll('[data-remove-line]').forEach(b=>b.onclick=()=>{timedLyrics.splice(Number(b.dataset.removeLine),1);renderTimingList();});}
$('song-form').onsubmit=async e=>{e.preventDefault();stopLyricPreview();const af=$('song-audio').files[0],cf=$('song-cover').files[0];if(!af)return toast('Selecciona un audio.',true);if(af.size>50*1024*1024||cf&&cf.size>10*1024*1024)return toast('Audio máximo 50 MB y portada máximo 10 MB.',true);const btn=e.submitter;btn.disabled=true;const id=crypto.randomUUID(),ext=f=>(f.name.split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,'')||'bin',ap=`${session.user.id}/${id}.${ext(af)}`;let cp=null;try{let r=await db.storage.from('roleplay-audio').upload(ap,af,{contentType:af.type||'audio/mpeg'});if(r.error)throw r.error;if(cf){cp=`${session.user.id}/${id}.${ext(cf)}`;r=await db.storage.from('roleplay-covers').upload(cp,cf,{contentType:cf.type});if(r.error)throw r.error;}const campaignId=$('song-campaign-id').value||null;const {error}=await db.from('songs').insert({title:$('song-title').value.trim(),artist:$('song-artist').value.trim()||null,campaign:campaigns.find(c=>c.id===campaignId)?.name||null,campaign_id:campaignId,description:$('song-description').value.trim()||null,lyrics:$('song-lyrics').value||null,lyrics_timed:timedLyrics,audio_path:ap,cover_path:cp,created_by:session.user.id});if(error)throw error;e.target.reset();timedLyrics=[];lyricLines=[];$('lyrics-raw').value='';stopLyricPreview();renderTimingList();await loadAll();showView('library');currentCampaignFilter=campaignId;renderSongs();toast('¡Canción subida a la biblioteca!');}catch(err){await db.storage.from('roleplay-audio').remove([ap]);if(cp)await db.storage.from('roleplay-covers').remove([cp]);toast(err.message,true);}finally{btn.disabled=false;}};
async function deleteSong(s){if(!canEditSong(s))return toast('Solo puedes eliminar canciones que hayas subido tú.',true);if(!confirm(`¿Eliminar "${s.title}"? Esta acción no se puede deshacer.`))return;try{const {error}=await db.from('songs').delete().eq('id',s.id);if(error)throw error;await db.storage.from('roleplay-audio').remove([s.audio_path]);if(s.cover_path)await db.storage.from('roleplay-covers').remove([s.cover_path]);adminCloseModal();await loadAll();toast('Canción eliminada.');}catch(err){toast(err.message,true);}}
function playSong(i){if(i<0||i>=songs.length)return;if(activeRoom){const roomSong=songs[i];if(roomSong)return roomSelectSong(roomSong,true);return;}currentIndex=i;const s=songs[i];updateFullPlayerDescription(s);audio.src=s.audioUrl;audio.volume=Number($('volume').value);audio.play().catch(()=>toast('Pulsa reproducir para iniciar.'));$('player-title').textContent=s.title;$('player-artist').textContent=[s.artist,campaigns.find(c=>c.id===s.campaign_id)?.name].filter(Boolean).join(' · ')||'Canción de rol';$('player-cover').style.backgroundImage=s.coverUrl?`url("${s.coverUrl}")`:'';$('player-cover').textContent=s.coverUrl?'':'♫';$('full-title').textContent=s.title;$('full-artist').textContent=[s.artist,campaigns.find(c=>c.id===s.campaign_id)?.name].filter(Boolean).join(' · ')||'Canción de rol';$('full-cover').style.backgroundImage=s.coverUrl?`url("${s.coverUrl}")`:'';$('full-cover').textContent=s.coverUrl?'':'♫';renderKaraoke();}
function fmt(n){if(!Number.isFinite(n))return'0:00';return`${Math.floor(n/60)}:${String(Math.floor(n%60)).padStart(2,'0')}`;}
function setVolume(v){const n=Math.max(0,Math.min(1,Number(v)));audio.volume=n;$('volume').value=n;$('full-volume').value=n;localStorage.setItem('roleplay_music_volume',String(n));}
$('volume').value=localVolume;$('full-volume').value=localVolume;audio.volume=localVolume;$('volume').oninput=e=>setVolume(e.target.value);$('full-volume').oninput=e=>setVolume(e.target.value);
$('play-button').onclick=$('full-play').onclick=()=>{if(currentIndex<0){if(songs.length)playSong(0);return;}if(audio.paused)audio.play();else audio.pause();};
$('prev-button').onclick=$('full-prev').onclick=()=>{if(songs.length)playSong(currentIndex<=0?songs.length-1:currentIndex-1);};
$('next-button').onclick=$('full-next').onclick=()=>{if(songs.length)playSong(currentIndex>=songs.length-1?0:currentIndex+1);};
function updateProgress(){const dur=audio.duration||0,cur=audio.currentTime||0;for(const [p,c,d] of [['progress','current-time','duration'],['full-progress','full-current','full-duration']]){$(p).value=dur?cur/dur*100:0;$(c).textContent=fmt(cur);$(d).textContent=fmt(dur);}updateKaraoke();}
audio.ontimeupdate=updateProgress;audio.onpause=()=>{$('play-button').textContent=$('full-play').textContent='▶';};audio.onplay=()=>{$('play-button').textContent=$('full-play').textContent='Ⅱ';};audio.onended=()=>{if(songs.length)playSong((currentIndex+1)%songs.length);};
$('progress').oninput=$('full-progress').oninput=e=>{if(audio.duration)audio.currentTime=Number(e.target.value)/100*audio.duration;};
function openFullPlayer(){$('full-player').classList.remove('hidden');document.body.classList.add('full-player-open');}
function closeFullPlayer(){$('full-player').classList.add('hidden');document.body.classList.remove('full-player-open');}
$('expand-player').onclick=openFullPlayer;$('close-full-player').onclick=closeFullPlayer;
// En móvil también se puede abrir el reproductor tocando la carátula o el título.
$('player-cover').onclick=openFullPlayer;$('player-title').onclick=openFullPlayer;$('player-artist').onclick=openFullPlayer;
$('player-cover').style.cursor=$('player-title').style.cursor=$('player-artist').style.cursor='pointer';
$('player-cover').setAttribute('role','button');$('player-title').setAttribute('role','button');$('player-cover').setAttribute('aria-label','Abrir reproductor grande');$('player-title').setAttribute('aria-label','Abrir reproductor grande');
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('admin-modal').classList.contains('hidden'))adminCloseModal();else if(!$('full-player').classList.contains('hidden'))closeFullPlayer();}});
function renderKaraoke(){const s=songs[currentIndex],box=$('karaoke-lines');if(!s){box.innerHTML='<p class="karaoke-placeholder">Selecciona una canción para ver su letra.</p>';return;}const timed=Array.isArray(s.lyrics_timed)?s.lyrics_timed:[];if(!timed.length){box.innerHTML=(s.lyrics||'').trim()?`<p class="karaoke-placeholder">Esta canción todavía no tiene tiempos marcados. Su letra está guardada, pero necesita sincronización.</p><div class="plain-lyrics">${escapeHtml(s.lyrics||'').replace(/\n/g,'<br>')}</div>`:'<p class="karaoke-placeholder">Esta canción todavía no tiene letra.</p>';return;}box.innerHTML=timed.map((l,i)=>`<p class="karaoke-line" data-kline="${i}">${escapeHtml(l.text)}</p>`).join('');updateKaraoke();}
function updateKaraoke(){const s=songs[currentIndex];if(!s||!Array.isArray(s.lyrics_timed)||!s.lyrics_timed.length)return;const timed=s.lyrics_timed;let active=-1;for(let i=0;i<timed.length;i++){if(audio.currentTime>=Number(timed[i].time))active=i;else break;}document.querySelectorAll('.karaoke-line').forEach((el,i)=>{el.classList.toggle('current',i===active);el.classList.toggle('past',i<active);el.classList.toggle('upcoming',i>active);if(i===active)el.scrollIntoView({behavior:'smooth',block:'center'});});}
function init(){if(!sb||!CONFIG.supabaseUrl||!CONFIG.supabaseAnonKey){setConnection(false,'Configura Supabase');return;}db=sb.createClient(CONFIG.supabaseUrl,CONFIG.supabaseAnonKey);db.auth.getSession().then(async({data,error})=>{if(error)throw error;session=data.session;if(session){await loadProfile();updateIdentity();await loadAll();}else{$('identity-panel').classList.remove('hidden');$('app-content').classList.add('hidden');}setConnection(true,'Conectado a Supabase');}).catch(e=>{setConnection(false,'Error de conexión');toast(e.message,true);});db.auth.onAuthStateChange(async(_event,s)=>{session=s;if(session){try{await loadProfile();updateIdentity();await loadAll();}catch(e){toast(e.message,true);}}});}
renderTimingList();init();


// ===== ROLEPLAY MUSIC 3.0: SALAS SINCRONIZADAS =====
let activeRoom=null, roomChannel=null, roomApplyingRemote=false, roomHeartbeat=null;
function roomPlaylist(){
 if(!activeRoom)return [];
 return activeRoom.campaign_id ? songs.filter(s=>s.campaign_id===activeRoom.campaign_id) : songs;
}
function updateRoomCampaignOptions(){
 const sel=$('new-room-campaign');if(!sel)return;
 const keep=sel.value;
 sel.innerHTML='<option value="">Sala general · Todas las canciones</option>'+campaigns.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
 if([...sel.options].some(o=>o.value===keep))sel.value=keep;
}
const oldLoadAll=loadAll;
loadAll=async function(){await oldLoadAll();updateRoomCampaignOptions();if(activeRoom)renderRoomPlaylist();};
const oldShowView=showView;
showView=function(v){oldShowView(v);if(v==='rooms'){updateRoomCampaignOptions();renderRoomPlaylist();}};
function makeRoomCode(){return Array.from(crypto.getRandomValues(new Uint8Array(4))).map(x=>(x%36).toString(36)).join('').toUpperCase();}
function roomSongById(id){return songs.find(s=>s.id===id)||null;}
function renderRoomPlaylist(){
 const list=roomPlaylist(),box=$('room-playlist');if(!box)return;
 $('room-playlist-count').textContent=`${list.length} ${list.length===1?'canción':'canciones'}`;
 box.innerHTML='';
 if(!activeRoom||!list.length){box.innerHTML='<div class="empty-state"><h3>No hay canciones en esta lista</h3><p>Añade canciones a esta campaña o elige una sala general.</p></div>';return;}
 list.forEach((s,i)=>{
  const row=document.createElement('button');row.type='button';row.className='room-song-row'+(s.id===activeRoom.current_song_id?' selected':'');
  const art=document.createElement('span');art.className='room-song-art';if(s.coverUrl){art.style.backgroundImage=`url("${s.coverUrl}")`;art.textContent='';}else art.textContent='♫';
  const meta=document.createElement('span');meta.className='room-song-meta';const title=document.createElement('strong');title.textContent=s.title;const artist=document.createElement('small');artist.textContent=s.artist||'Canción de rol';meta.append(title,artist);
  const action=document.createElement('span');action.textContent=s.id===activeRoom.current_song_id?'SONANDO':'▶';row.append(art,meta,action);row.onclick=()=>roomSelectSong(s,true);box.append(row);
 });
}
async function createRoom(e){
 e.preventDefault();const name=$('new-room-name').value.trim(),campaignId=$('new-room-campaign').value||null;
 if(!name)return toast('Pon un nombre a la sala.',true);
 const code=makeRoomCode();
 try{
  const {data,error}=await db.rpc('create_room',{p_name:name,p_room_code:code,p_campaign_id:campaignId});
  if(error)throw error;
  const createdRoom=Array.isArray(data)?data[0]:data;
  if(!createdRoom)throw new Error('Supabase no devolvió la sala creada.');
  $('create-room-form').reset();await enterRoom(createdRoom);toast('Sala creada. Comparte el código con tus amigos.');
 }catch(err){toast(err.message||'No se pudo crear la sala.',true);}
}
async function joinRoom(e){
 e.preventDefault();const code=$('join-room-code').value.trim().toUpperCase();
 if(!code)return;
 try{const {data,error}=await db.rpc('join_room_by_code',{p_code:code});if(error)throw error;const room=Array.isArray(data)?data[0]:data;if(!room)throw Error('No encontramos ninguna sala con ese código.');$('join-room-form').reset();await enterRoom(room);}
 catch(err){toast(err.message||'No se pudo entrar en la sala.',true);}
}
async function enterRoom(room){
 if(roomChannel){await db.removeChannel(roomChannel);roomChannel=null;}
 activeRoom=room;
 $('active-room').classList.remove('hidden');$('rooms-empty').classList.add('hidden');
 $('active-room-name').textContent=room.name;
 const campaign=campaigns.find(c=>c.id===room.campaign_id);
 $('active-room-subtitle').textContent=campaign?`Lista exclusiva: ${campaign.name}`:'Sala general · Todas las campañas';
 $('active-room-code').textContent=room.room_code;
 renderRoomPlaylist();
 roomChannel=db.channel('room-'+room.id)
  .on('postgres_changes',{event:'UPDATE',schema:'public',table:'rooms',filter:`id=eq.${room.id}`},payload=>{const next=payload.new;activeRoom=next;applyRemoteRoomState(next);})
  .on('postgres_changes',{event:'DELETE',schema:'public',table:'rooms',filter:`id=eq.${room.id}`},()=>{
    if(!activeRoom || activeRoom.id!==room.id) return;
    if(roomHeartbeat){clearInterval(roomHeartbeat);roomHeartbeat=null;}
    const ch=roomChannel;roomChannel=null;
    if(ch) db.removeChannel(ch).catch(()=>{});
    activeRoom=null;roomApplyingRemote=false;audio.pause();delete audio.dataset.roomSongId;
    $('active-room').classList.add('hidden');$('rooms-empty').classList.remove('hidden');
    $('room-sync-status').textContent='Sala cerrada';
    toast('El anfitrión ha cerrado la sala.');
  })
  .subscribe(status=>{$('room-sync-status').textContent=status==='SUBSCRIBED'?'● Sincronización en directo':'Conectando…';});
 await applyRemoteRoomState(room);
 if(roomHeartbeat)clearInterval(roomHeartbeat);
 roomHeartbeat=setInterval(()=>{if(activeRoom&&session&&activeRoom.created_by===session.user.id&&!audio.paused&&currentRoomSong()){publishRoomState(true).catch(()=>{});}},12000);
}
function currentRoomSong(){return activeRoom?roomSongById(activeRoom.current_song_id):null;}
async function applyRemoteRoomState(state){
 if(!state)return;activeRoom=state;renderRoomPlaylist();
 const song=roomSongById(state.current_song_id);
 if(!song){if(currentIndex>=0&&activeRoom){audio.pause();}$('room-song-title').textContent='Esperando canción';$('room-song-artist').textContent='Elige una canción de la lista';$('room-cover').style.backgroundImage='';$('room-cover').textContent='♫';return;}
 const needsSource=audio.dataset.roomSongId!==song.id;
roomApplyingRemote=true;

if(needsSource){
  const roomAudioUrl=await window.rpmFreshAudioUrl(song);
  audio.src=roomAudioUrl;
  audio.dataset.roomSongId=song.id;
  currentIndex=songs.findIndex(s=>s.id===song.id);
  syncPlayerDisplay(song);
}
 const elapsed=state.is_playing?Math.max(0,(Date.now()-new Date(state.updated_at).getTime())/1000):0;
 const target=Math.max(0,Number(state.position_seconds||0)+elapsed);
 if(Number.isFinite(audio.duration)&&Math.abs(audio.currentTime-target)>1.35)audio.currentTime=Math.min(target,audio.duration||target);
 else if(!Number.isFinite(audio.duration))audio.addEventListener('loadedmetadata',()=>{if(Math.abs(audio.currentTime-target)>1.35)audio.currentTime=Math.min(target,audio.duration||target);if(state.is_playing)audio.play().catch(()=>{});else audio.pause();},{once:true});
 if(state.is_playing){try{await audio.play();}catch(e){$('room-sync-status').textContent='Pulsa reproducir para permitir el audio en tu navegador.';}}
 else audio.pause();
 roomApplyingRemote=false;
 $('room-song-title').textContent=song.title;$('room-song-artist').textContent=song.artist||'Canción de rol';
 $('room-cover').style.backgroundImage=song.coverUrl?`url("${song.coverUrl}")`:'';$('room-cover').textContent=song.coverUrl?'':'♫';
 renderRoomKaraoke(song);
}
function updateFullPlayerDescription(song){
 const artist=$('full-artist');if(!artist)return;
 let box=$('full-description');
 if(!box){box=document.createElement('div');box.id='full-description';box.style.cssText='width:100%;max-width:560px;margin:12px auto 0;padding:0 18px;box-sizing:border-box;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.5;color:var(--text-secondary, #b8b8c5);';artist.insertAdjacentElement('afterend',box);}
 else if(box.previousElementSibling!==artist)artist.insertAdjacentElement('afterend',box);
 const description=(song?.description||'').trim();
 box.textContent=description;box.hidden=!description;
}
function syncPlayerDisplay(song){
 updateFullPlayerDescription(song);
 $('player-title').textContent=song.title;$('player-artist').textContent=song.artist||'Canción de rol';
 $('player-cover').style.backgroundImage=song.coverUrl?`url("${song.coverUrl}")`:'';$('player-cover').textContent=song.coverUrl?'':'♫';
 $('full-title').textContent=song.title;$('full-artist').textContent=song.artist||'Canción de rol';
 $('full-cover').style.backgroundImage=song.coverUrl?`url("${song.coverUrl}")`:'';$('full-cover').textContent=song.coverUrl?'':'♫';
 renderKaraoke();
}
async function publishRoomState(playing){
 if(!activeRoom||roomApplyingRemote)return;
 const {error}=await db.from('rooms').update({current_song_id:activeRoom.current_song_id,is_playing:playing,position_seconds:Number(audio.currentTime||0),updated_at:new Date().toISOString()}).eq('id',activeRoom.id);
 if(error)throw error;
}
async function roomSelectSong(song,autoplay){
 if(!activeRoom)return;
 const allowed=roomPlaylist().some(s=>s.id===song.id);
 if(!allowed)return toast('Esta canción no pertenece a la lista de reproducción de esta sala.',true);
 activeRoom.current_song_id=song.id;audio.dataset.roomSongId='';
 const {error}=await db.from('rooms').update({current_song_id:song.id,is_playing:!!autoplay,position_seconds:0,updated_at:new Date().toISOString()}).eq('id',activeRoom.id);
 if(error){toast(error.message,true);return;}
 await applyRemoteRoomState({...activeRoom,current_song_id:song.id,is_playing:!!autoplay,position_seconds:0,updated_at:new Date().toISOString()});
}
async function roomToggle(){
 if(!activeRoom)return;
 if(!activeRoom.current_song_id){const list=roomPlaylist();if(!list.length)return toast('No hay canciones disponibles en esta sala.');return roomSelectSong(list[0],true);}
 await publishRoomState(audio.paused);
}
async function roomNext(direction=1){
 if(!activeRoom)return;
 const list=roomPlaylist();if(!list.length)return toast('No hay canciones disponibles en esta sala.');
 let index=list.findIndex(s=>s.id===activeRoom.current_song_id);index=index<0?0:(index+direction+list.length)%list.length;
 await roomSelectSong(list[index],true);
}
$('create-room-form').addEventListener('submit',createRoom);
$('join-room-form').addEventListener('submit',joinRoom);
$('room-play').onclick=roomToggle;
$('room-next').onclick=()=>roomNext(1);
$('room-prev').onclick=()=>roomNext(-1);
$('leave-room').onclick=async()=>{if(roomChannel){await db.removeChannel(roomChannel);roomChannel=null;}if(roomHeartbeat)clearInterval(roomHeartbeat);activeRoom=null;$('active-room').classList.add('hidden');$('rooms-empty').classList.remove('hidden');audio.pause();delete audio.dataset.roomSongId;};
$('copy-room-code').onclick=()=>{if(activeRoom)navigator.clipboard.writeText(activeRoom.room_code).then(()=>toast('Código copiado.')).catch(()=>toast('No se pudo copiar el código.',true));};
function renderRoomKaraoke(song){
 const box=$('karaoke-lines');
 // Los avisos periódicos de sincronización de la sala no deben reconstruir la letra.
 // Solo la dibujamos cuando cambia la canción o aún no se ha creado su contenido.
 if(box.dataset.roomKaraokeSongId===song.id)return;
 const timed=Array.isArray(song.lyrics_timed)?song.lyrics_timed:[];
 if(!timed.length){box.innerHTML=song.lyrics?`<p class="karaoke-placeholder">Esta canción todavía no tiene tiempos marcados.</p><div class="plain-lyrics">${escapeHtml(song.lyrics).replace(/\n/g,'<br>')}</div>`:'<p class="karaoke-placeholder">Esta canción todavía no tiene letra.</p>';box.dataset.roomKaraokeSongId=song.id;return;}
 box.innerHTML=timed.map((l,i)=>`<p class="karaoke-line" data-kline="${i}">${escapeHtml(l.text)}</p>`).join('');
 box.dataset.roomKaraokeSongId=song.id;
}
let lastRoomKaraokeActive=null;
const previousUpdateKaraoke=updateKaraoke;
updateKaraoke=function(){
 if(activeRoom&&currentRoomSong()){
  const timed=Array.isArray(currentRoomSong().lyrics_timed)?currentRoomSong().lyrics_timed:[];
  let active=-1;
  for(let i=0;i<timed.length;i++){if(audio.currentTime>=Number(timed[i].time))active=i;else break;}
  document.querySelectorAll('.karaoke-line').forEach((el,i)=>{
   el.classList.toggle('current',i===active);
   el.classList.toggle('past',i<active);
   el.classList.toggle('upcoming',i>active);
  });
  // Desplazar solo al cambiar de frase, no en cada actualización del reproductor.
  const songId=currentRoomSong().id, marker=`${songId}:${active}`;
  if(active>=0&&marker!==lastRoomKaraokeActive){
   lastRoomKaraokeActive=marker;
   document.querySelector(`.karaoke-line[data-kline="${active}"]`)?.scrollIntoView({behavior:'smooth',block:'center'});
  }
 }else{
  lastRoomKaraokeActive=null;
  previousUpdateKaraoke();
 }
};
const previousPlaySong=playSong;
playSong=function(i){if(activeRoom){const s=songs[i];if(s)return roomSelectSong(s,true);return;}previousPlaySong(i);};
const previousNext=audio.onended;
audio.onended=()=>{if(activeRoom){roomNext(1);}else if(songs.length)playSong((currentIndex+1)%songs.length);};
$('play-button').onclick=$('full-play').onclick=async()=>{if(activeRoom){await roomToggle();return;}if(currentIndex<0){if(songs.length)previousPlaySong(0);return;}if(audio.paused)audio.play();else audio.pause();};
$('prev-button').onclick=$('full-prev').onclick=()=>{if(activeRoom){roomNext(-1);return;}if(songs.length)previousPlaySong(currentIndex<=0?songs.length-1:currentIndex-1);};
$('next-button').onclick=$('full-next').onclick=()=>{if(activeRoom){roomNext(1);return;}if(songs.length)previousPlaySong(currentIndex>=songs.length-1?0:currentIndex+1);};
audio.addEventListener('seeked',()=>{if(activeRoom&&!roomApplyingRemote)publishRoomState(!audio.paused).catch(e=>toast(e.message,true));});
audio.addEventListener('play',()=>{if(activeRoom&&!roomApplyingRemote)publishRoomState(true).catch(()=>{});});
audio.addEventListener('pause',()=>{if(activeRoom&&!roomApplyingRemote&&audio.dataset.roomSongId)publishRoomState(false).catch(()=>{});});
audio.addEventListener('timeupdate',()=>{if(activeRoom){$('room-time').textContent=fmt(audio.currentTime);$('room-duration').textContent=fmt(audio.duration);$('room-progress-fill').style.width=(audio.duration?audio.currentTime/audio.duration*100:0)+'%';}});

// En la biblioteca individual, la reproducción también respeta la colección
// de la canción actual: campaña concreta o canciones sin campaña.
function localPlaylist(){
 if(currentIndex<0||!songs[currentIndex])return songs.filter(s=>!s.campaign_id);
 const campaignId=songs[currentIndex].campaign_id;
 return songs.filter(s=>campaignId?s.campaign_id===campaignId:!s.campaign_id);
}
function localNext(direction){
 const list=localPlaylist();if(!list.length)return;
 let i=list.findIndex(s=>s.id===songs[currentIndex]?.id);
 i=i<0?0:(i+direction+list.length)%list.length;
 const nextIndex=songs.findIndex(s=>s.id===list[i].id);
 previousPlaySong(nextIndex);
}
const playSongBeforeCampaignGuard=playSong;
playSong=function(i){
 if(activeRoom){const s=songs[i];if(s)return roomSelectSong(s,true);return;}
 playSongBeforeCampaignGuard(i);
};
$('next-button').onclick=$('full-next').onclick=()=>{if(activeRoom){roomNext(1);return;}localNext(1);};
$('prev-button').onclick=$('full-prev').onclick=()=>{if(activeRoom){roomNext(-1);return;}localNext(-1);};
audio.onended=()=>{if(activeRoom){roomNext(1);}else localNext(1);};


// ===== PANEL DE ADMINISTRACIÓN =====
let adminUsers=[],adminRooms=[];
function isAdmin(){return !!profile&&profile.role==='admin';}
const baseUpdateIdentity=updateIdentity;
updateIdentity=function(){baseUpdateIdentity();document.querySelectorAll('.admin-nav').forEach(x=>x.classList.toggle('hidden',!isAdmin()));if(isAdmin())refreshAdmin().catch(e=>toast('Panel admin: '+e.message,true));};
const baseLoadAll=loadAll;
loadAll=async function(){await baseLoadAll();if(isAdmin())await refreshAdmin();};
const baseShowView=showView;
showView=function(v){if(v==='admin'&&!isAdmin()){toast('No tienes permisos de administrador.',true);return;}baseShowView(v);if(v==='admin')refreshAdmin().catch(e=>toast(e.message,true));};
document.querySelectorAll('[data-admin-tab]').forEach(btn=>btn.addEventListener('click',()=>{
 document.querySelectorAll('[data-admin-tab]').forEach(x=>x.classList.toggle('active',x===btn));
 ['songs','campaigns','users','rooms'].forEach(k=>$('admin-'+k+'-panel').classList.toggle('hidden',k!==btn.dataset.adminTab));
}));
async function refreshAdmin(){
 if(!isAdmin())return;
 const [u,r]=await Promise.all([
  db.from('profiles').select('id,username,role,created_at').order('created_at',{ascending:false}),
  db.from('rooms').select('id,name,room_code,campaign_id,created_by,created_at').order('created_at',{ascending:false})
 ]);
 if(u.error)throw u.error;if(r.error)throw r.error;
 adminUsers=u.data||[];adminRooms=r.data||[];
 $('admin-song-count').textContent=songs.length;$('admin-campaign-count').textContent=campaigns.length;$('admin-user-count').textContent=adminUsers.length;$('admin-room-count').textContent=adminRooms.length;
 renderAdminSongs();renderAdminCampaigns();renderAdminUsers();renderAdminRooms();
}
function adminOpenModal(title,body){
 $('admin-modal-content').innerHTML=`<span class="eyebrow">ADMINISTRACIÓN</span><h2>${escapeHtml(title)}</h2>${body}`;
 $('admin-modal').classList.remove('hidden');
}
function adminCloseModal(){$('admin-modal').classList.add('hidden');$('admin-modal-content').innerHTML='';}
$('admin-modal-close').onclick=adminCloseModal;
// El modal no se cierra al pulsar fuera: evita perder formularios por un toque accidental.
// Se cierra con Guardar/Cancelar, el botón X o Escape.
function renderAdminSongs(){
 const q=($('admin-song-search')?.value||'').toLowerCase(),box=$('admin-songs-list');if(!box)return;box.innerHTML='';
 const list=songs.filter(s=>[s.title,s.artist,s.description].join(' ').toLowerCase().includes(q));
 if(!list.length){box.innerHTML='<div class="empty-state">No hay canciones que coincidan.</div>';return;}
 list.forEach(s=>{
  const row=document.createElement('div');row.className='admin-row';
  const art=document.createElement('div');art.className='admin-row-cover';if(s.coverUrl)art.style.backgroundImage=`url("${s.coverUrl}")`;else art.textContent='♫';
  const info=document.createElement('div');info.className='admin-row-info';const strong=document.createElement('strong');strong.textContent=s.title;const small=document.createElement('small');small.textContent=[s.artist,campaigns.find(c=>c.id===s.campaign_id)?.name||'Sin campaña'].filter(Boolean).join(' · ');info.append(strong,small);
  const actions=document.createElement('div');actions.className='admin-row-actions';const edit=document.createElement('button');edit.className='secondary-button';edit.textContent='Editar';edit.onclick=()=>editSongAdmin(s);const del=document.createElement('button');del.className='danger-button';del.textContent='Eliminar';del.onclick=()=>deleteSong(s);actions.append(edit,del);row.append(art,info,actions);box.append(row);
 });
}
function canEditSong(s){return !!session?.user?.id && (profile?.role==='admin' || s?.created_by===session.user.id);}
function editSongAdmin(s){
 if(!canEditSong(s)){toast('Solo puedes editar canciones que hayas subido tú.',true);return;}
 const isOwner=s.created_by===session.user.id && profile?.role!=='admin';
 const opts='<option value="">Sin campaña</option>'+campaigns.map(c=>`<option value="${c.id}" ${c.id===s.campaign_id?'selected':''}>${escapeHtml(c.name)}</option>`).join('');
 // En móviles, algunas reglas del tema ocultaban o comprimían el botón de borrado.
 // Este ajuste solo afecta al formulario de canción en pantallas estrechas.
 if(!document.getElementById('song-delete-mobile-style')){
  const style=document.createElement('style');style.id='song-delete-mobile-style';
  style.textContent='@media (max-width: 640px){#admin-song-edit .admin-modal-actions{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:10px!important;width:100%!important;}#admin-song-edit .admin-modal-actions button,#admin-song-edit #ae-delete{display:flex!important;align-items:center!important;justify-content:center!important;box-sizing:border-box!important;width:100%!important;min-height:48px!important;margin:0!important;flex:0 0 auto!important;}#admin-song-edit #ae-delete{order:0!important;visibility:visible!important;opacity:1!important;}#admin-song-edit #ae-cancel{order:1!important;}#admin-song-edit .admin-modal-actions button[type=submit]{order:2!important;}}';
  document.head.appendChild(style);
 }
 adminOpenModal('Editar canción',`<form id="admin-song-edit" class="admin-edit-form">
  <label>Título<input id="ae-title" maxlength="90" required value="${escapeHtml(s.title)}"></label>
  <label>Artista / personaje<input id="ae-artist" maxlength="90" value="${escapeHtml(s.artist||'')}"></label>
  <label>Campaña<select id="ae-campaign">${opts}</select></label>
  <label>Descripción<textarea id="ae-description" rows="3">${escapeHtml(s.description||'')}</textarea></label>
  <label>Letra<textarea id="ae-lyrics" rows="6">${escapeHtml(s.lyrics||'')}</textarea></label>
  <label>Marcas karaoke (JSON)<textarea id="ae-timed" rows="4">${escapeHtml(JSON.stringify(s.lyrics_timed||[],null,2))}</textarea><small>Formato: [{"time": 1.25, "text": "Verso"}]</small></label>
  <label>Reemplazar portada (opcional)<input id="ae-cover" type="file" accept="image/png,image/jpeg,image/webp"></label>
  <label>Reemplazar audio (opcional)<input id="ae-audio" type="file" accept="audio/*"></label>
  <div class="admin-modal-actions"><button type="button" class="danger-button" id="ae-delete">Eliminar canción</button><button type="button" class="secondary-button" id="ae-cancel">Cancelar</button><button class="primary-button" type="submit">Guardar cambios</button></div>
 </form>`);
 $('ae-delete').onclick=async()=>{const button=$('ae-delete');button.disabled=true;await deleteSong(s);button.disabled=false;};
 $('ae-cancel').onclick=adminCloseModal;
 $('admin-song-edit').onsubmit=async e=>{
  e.preventDefault();const btn=e.submitter;btn.disabled=true;let newCover=null,newAudio=null;
  try{
   let timed=JSON.parse($('ae-timed').value||'[]');if(!Array.isArray(timed))throw Error('Las marcas karaoke deben ser una lista JSON.');
   const cf=$('ae-cover').files[0],af=$('ae-audio').files[0],id=crypto.randomUUID();
   if(cf){if(cf.size>10*1024*1024)throw Error('La portada supera 10 MB.');newCover=`${session.user.id}/song-cover-${id}.${cf.name.split('.').pop().toLowerCase()}`;let up=await db.storage.from('roleplay-covers').upload(newCover,cf,{contentType:cf.type});if(up.error)throw up.error;}
   if(af){if(af.size>50*1024*1024)throw Error('El audio supera 50 MB.');newAudio=`${session.user.id}/song-audio-${id}.${af.name.split('.').pop().toLowerCase()}`;let up=await db.storage.from('roleplay-audio').upload(newAudio,af,{contentType:af.type||'audio/mpeg'});if(up.error)throw up.error;}
   const campId=$('ae-campaign').value||null,camp=campaigns.find(c=>c.id===campId);
   const patch={title:$('ae-title').value.trim(),artist:$('ae-artist').value.trim()||null,campaign:camp?.name||null,campaign_id:campId,description:$('ae-description').value.trim()||null,lyrics:$('ae-lyrics').value,lyrics_timed:timed};
   if(newCover)patch.cover_path=newCover;if(newAudio)patch.audio_path=newAudio;
   const {error}=await db.from('songs').update(patch).eq('id',s.id);if(error)throw error;
   if(newCover&&s.cover_path)await db.storage.from('roleplay-covers').remove([s.cover_path]);
   if(newAudio&&s.audio_path)await db.storage.from('roleplay-audio').remove([s.audio_path]);
   adminCloseModal();await loadAll();toast('Canción actualizada.');
  }catch(err){if(newCover)await db.storage.from('roleplay-covers').remove([newCover]);if(newAudio)await db.storage.from('roleplay-audio').remove([newAudio]);toast(err.message||'No se pudo guardar.',true);}
  finally{btn.disabled=false;}
 };
}
function renderAdminCampaigns(){
 const box=$('admin-campaigns-list');if(!box)return;box.innerHTML='';
 campaigns.forEach(c=>{const row=document.createElement('div');row.className='admin-row';const art=document.createElement('div');art.className='admin-row-cover';if(c.coverUrl)art.style.backgroundImage=`url("${c.coverUrl}")`;else art.textContent='▣';const info=document.createElement('div');info.className='admin-row-info';const st=document.createElement('strong');st.textContent=c.name;const sm=document.createElement('small');sm.textContent=`${songs.filter(s=>s.campaign_id===c.id).length} canciones`;info.append(st,sm);const actions=document.createElement('div');actions.className='admin-row-actions';const edit=document.createElement('button');edit.className='secondary-button';edit.textContent='Editar';edit.onclick=()=>editCampaignAdmin(c);const del=document.createElement('button');del.className='danger-button';del.textContent='Eliminar';del.onclick=()=>deleteCampaignAdmin(c);actions.append(edit,del);row.append(art,info,actions);box.append(row);});
 if(!campaigns.length)box.innerHTML='<div class="empty-state">No hay campañas.</div>';
}
function editCampaignAdmin(c){
 adminOpenModal('Editar campaña',`<form id="admin-campaign-edit" class="admin-edit-form"><label>Nombre<input id="ac-name" maxlength="90" required value="${escapeHtml(c.name)}"></label><label>Descripción<textarea id="ac-description" rows="3">${escapeHtml(c.description||'')}</textarea></label><label>Reemplazar portada (opcional)<input id="ac-cover" type="file" accept="image/png,image/jpeg,image/webp"></label><div class="admin-modal-actions"><button type="button" class="secondary-button" id="ac-cancel">Cancelar</button><button class="primary-button" type="submit">Guardar cambios</button></div></form>`);
 $('ac-cancel').onclick=adminCloseModal;$('admin-campaign-edit').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;let path=null;try{const file=$('ac-cover').files[0];if(file){if(file.size>10*1024*1024)throw Error('La portada supera 10 MB.');path=`${session.user.id}/admin-campaign-${crypto.randomUUID()}.${file.name.split('.').pop().toLowerCase()}`;const up=await db.storage.from('roleplay-covers').upload(path,file,{contentType:file.type});if(up.error)throw up.error;}const patch={name:$('ac-name').value.trim(),description:$('ac-description').value.trim()||null};if(path)patch.cover_path=path;const {error}=await db.from('campaigns').update(patch).eq('id',c.id);if(error)throw error;if(path&&c.cover_path)await db.storage.from('roleplay-covers').remove([c.cover_path]);adminCloseModal();await loadAll();toast('Campaña actualizada.');}catch(err){if(path)await db.storage.from('roleplay-covers').remove([path]);toast(err.message,true);}finally{btn.disabled=false;}};
}
async function deleteCampaignAdmin(c){
 if(!confirm(`¿Eliminar la campaña "${c.name}"? Las canciones se conservarán, pero quedarán sin campaña.`))return;
 try{const {error}=await db.from('campaigns').delete().eq('id',c.id);if(error)throw error;if(c.cover_path)await db.storage.from('roleplay-covers').remove([c.cover_path]);await loadAll();toast('Campaña eliminada.');}catch(e){toast(e.message,true);}
}
function renderAdminUsers(){
 const q=($('admin-user-search')?.value||'').toLowerCase(),box=$('admin-users-list');if(!box)return;box.innerHTML='';
 adminUsers.filter(u=>u.username.toLowerCase().includes(q)).forEach(u=>{
  const row=document.createElement('div');row.className='admin-row user-admin-row';const avatar=document.createElement('div');avatar.className='admin-avatar';avatar.textContent=(u.username||'?').slice(0,1).toUpperCase();const info=document.createElement('div');info.className='admin-row-info';const name=document.createElement('strong');name.textContent=u.username;const small=document.createElement('small');small.textContent=u.id===session.user.id?'Tu cuenta · '+u.role:'Miembro · '+u.role;info.append(name,small);const actions=document.createElement('div');actions.className='admin-row-actions';
  if(u.id===session.user.id){const tag=document.createElement('span');tag.className='admin-self-tag';tag.textContent='Tú';actions.append(tag);}else{const edit=document.createElement('button');edit.className='secondary-button';edit.textContent='Gestionar';edit.onclick=()=>editUserAdmin(u);const kick=document.createElement('button');kick.className='danger-button';kick.textContent='Expulsar de salas';kick.onclick=()=>kickUserFromRooms(u);actions.append(edit,kick);}
  row.append(avatar,info,actions);box.append(row);
 });
 if(!box.children.length)box.innerHTML='<div class="empty-state">No hay usuarios que coincidan.</div>';
}
function editUserAdmin(u){
 adminOpenModal('Gestionar usuario',`<form id="admin-user-edit" class="admin-edit-form"><label>Nombre visible<input id="au-name" maxlength="30" minlength="2" required value="${escapeHtml(u.username)}"></label><label>Permisos<select id="au-role"><option value="member" ${u.role==='member'?'selected':''}>Miembro</option><option value="admin" ${u.role==='admin'?'selected':''}>Administrador</option></select></label><p class="helper-text">Los cambios de rol se aplican en la base de datos. No compartas permisos de administrador con personas de confianza dudosa.</p><div class="admin-modal-actions"><button type="button" class="secondary-button" id="au-cancel">Cancelar</button><button class="primary-button" type="submit">Guardar usuario</button></div></form>`);
 $('au-cancel').onclick=adminCloseModal;$('admin-user-edit').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{const {error}=await db.rpc('admin_update_profile',{p_user_id:u.id,p_username:$('au-name').value.trim(),p_role:$('au-role').value});if(error)throw error;adminCloseModal();await refreshAdmin();toast('Usuario actualizado.');}catch(err){toast(err.message,true);}finally{btn.disabled=false;}};
}
async function kickUserFromRooms(u){
 if(!confirm(`¿Expulsar a ${u.username} de todas las salas?`))return;
 try{const {error}=await db.from('room_members').delete().eq('user_id',u.id);if(error)throw error;await refreshAdmin();toast('Usuario expulsado de sus salas actuales.');}catch(e){toast(e.message,true);}
}
function renderAdminRooms(){
 const box=$('admin-rooms-list');if(!box)return;box.innerHTML='';
 adminRooms.forEach(r=>{const row=document.createElement('div');row.className='admin-row';const avatar=document.createElement('div');avatar.className='admin-avatar';avatar.textContent='◉';const info=document.createElement('div');info.className='admin-row-info';const name=document.createElement('strong');name.textContent=r.name;const camp=campaigns.find(c=>c.id===r.campaign_id);const small=document.createElement('small');small.textContent=`Código ${r.room_code} · ${camp?camp.name:'Sala general'}`;info.append(name,small);const actions=document.createElement('div');actions.className='admin-row-actions';const del=document.createElement('button');del.className='danger-button';del.textContent='Cerrar sala';del.onclick=async()=>{if(!confirm(`¿Cerrar la sala "${r.name}"?`))return;try{const {error}=await db.from('rooms').delete().eq('id',r.id);if(error)throw error;await refreshAdmin();toast('Sala cerrada.');}catch(e){toast(e.message,true);}};actions.append(del);row.append(avatar,info,actions);box.append(row);});
 if(!adminRooms.length)box.innerHTML='<div class="empty-state">No hay salas creadas.</div>';
}
$('admin-song-search').addEventListener('input',renderAdminSongs);
$('admin-user-search').addEventListener('input',renderAdminUsers);


// ===== ROLEPLAY MUSIC 4.3: ESCUCHA PERSONAL + MOVIL =====
let personalQueue = JSON.parse(localStorage.getItem('rpm_personal_queue')||'[]');
let shuffleEnabled = localStorage.getItem('rpm_shuffle')==='true';
let repeatMode = localStorage.getItem('rpm_repeat')||'off';
let personalView='library';
function saveQueue(){localStorage.setItem('rpm_personal_queue',JSON.stringify(personalQueue));}
function queueAdd(id){if(!songs.some(s=>s.id===id))return;if(!personalQueue.includes(id))personalQueue.push(id);saveQueue();renderQueue();toast('Añadida a «Lista para ahora».');}
function setQueueFromList(list,startIndex){personalQueue=list.map(s=>s.id);if(shuffleEnabled){const current=list[startIndex]?.id;personalQueue=personalQueue.filter(id=>id!==current).sort(()=>Math.random()-.5);personalQueue.unshift(current);}saveQueue();renderQueue();}
function renderQueue(){const box=$('queue-list');if(!box)return;box.innerHTML='';const valid=personalQueue.filter(id=>songs.some(s=>s.id===id));personalQueue=valid;saveQueue();if(!valid.length){box.innerHTML='<div class="empty-state"><div class="empty-icon">♫</div><h3>Tu lista está vacía</h3><p>Añade canciones desde la biblioteca con el botón «＋ Cola».</p></div>';return;}valid.forEach((id,index)=>{const song=songs.find(s=>s.id===id);const row=document.createElement('div');row.className='queue-row'+(songs[currentIndex]?.id===id?' playing':'');const art=document.createElement('div');art.className='queue-art';if(song.coverUrl)art.style.backgroundImage=`url("${song.coverUrl}")`;else art.textContent='♫';const info=document.createElement('button');info.className='queue-track';info.innerHTML=`<strong>${escapeHtml(song.title)}</strong><small>${escapeHtml(song.artist||'')}</small>`;info.onclick=()=>playSong(songs.findIndex(s=>s.id===id));const up=document.createElement('button');up.textContent='↑';up.title='Mover arriba';up.disabled=index===0;up.onclick=()=>{[personalQueue[index-1],personalQueue[index]]=[personalQueue[index],personalQueue[index-1]];saveQueue();renderQueue();};const down=document.createElement('button');down.textContent='↓';down.title='Mover abajo';down.disabled=index===valid.length-1;down.onclick=()=>{[personalQueue[index+1],personalQueue[index]]=[personalQueue[index],personalQueue[index+1]];saveQueue();renderQueue();};const remove=document.createElement('button');remove.textContent='×';remove.title='Quitar';remove.onclick=()=>{personalQueue.splice(index,1);saveQueue();renderQueue();};row.append(art,info,up,down,remove);box.append(row);});}
function updateMediaSession(){if(!('mediaSession' in navigator)||currentIndex<0)return;const s=songs[currentIndex];try{navigator.mediaSession.metadata=new MediaMetadata({title:s.title,artist:s.artist||'ROLEPLAY MUSIC',album:campaigns.find(c=>c.id===s.campaign_id)?.name||'Biblioteca general',artwork:s.coverUrl?[{src:s.coverUrl,sizes:'512x512',type:'image/jpeg'}]:[]});navigator.mediaSession.playbackState=audio.paused?'paused':'playing';navigator.mediaSession.setActionHandler('play',()=>audio.play());navigator.mediaSession.setActionHandler('pause',()=>audio.pause());navigator.mediaSession.setActionHandler('previoustrack',previousPersonalTrack);navigator.mediaSession.setActionHandler('nexttrack',nextPersonalTrack);navigator.mediaSession.setActionHandler('seekto',d=>{if(Number.isFinite(d.seekTime))audio.currentTime=d.seekTime;});navigator.mediaSession.setActionHandler('seekbackward',d=>audio.currentTime=Math.max(0,audio.currentTime-(d.seekOffset||10)));navigator.mediaSession.setActionHandler('seekforward',d=>audio.currentTime=Math.min(audio.duration||Infinity,audio.currentTime+(d.seekOffset||10)));}catch(e){console.debug('Media Session no disponible',e);}}
function playSong(i){if(i<0||i>=songs.length)return;if(activeRoom){const roomSong=songs[i];if(roomSong)return roomSelectSong(roomSong,true);return;}currentIndex=i;const s=songs[i];updateFullPlayerDescription(s);audio.src=s.audioUrl;audio.volume=Number($('volume').value);audio.play().catch(()=>toast('Pulsa reproducir para iniciar.'));$('player-title').textContent=s.title;$('player-artist').textContent=[s.artist,campaigns.find(c=>c.id===s.campaign_id)?.name].filter(Boolean).join(' · ')||'Canción de rol';$('player-cover').style.backgroundImage=s.coverUrl?`url("${s.coverUrl}")`:'';$('player-cover').textContent=s.coverUrl?'':'♫';$('full-title').textContent=s.title;$('full-artist').textContent=[s.artist,campaigns.find(c=>c.id===s.campaign_id)?.name].filter(Boolean).join(' · ')||'Canción de rol';$('full-cover').style.backgroundImage=s.coverUrl?`url("${s.coverUrl}")`:'';$('full-cover').textContent=s.coverUrl?'':'♫';renderKaraoke();renderQueue();updateMediaSession();}
function nextPersonalTrack(){if(activeRoom){roomNext(1);return;}if(!songs.length)return;const id=songs[currentIndex]?.id;let idx=personalQueue.indexOf(id);if(repeatMode==='one'){audio.currentTime=0;audio.play();return;}if(idx<0){playSong((currentIndex+1)%songs.length);return;}if(shuffleEnabled&&idx===personalQueue.length-1){const rest=songs.filter(s=>s.id!==id).map(s=>s.id).sort(()=>Math.random()-.5);personalQueue=[id,...rest];idx=0;saveQueue();}const next=idx+1;if(next>=personalQueue.length){if(repeatMode==='all'){playSong(songs.findIndex(s=>s.id===personalQueue[0]));return;}audio.pause();return;}playSong(songs.findIndex(s=>s.id===personalQueue[next]));}
function previousPersonalTrack(){if(activeRoom){roomNext(-1);return;}if(audio.currentTime>3){audio.currentTime=0;return;}const id=songs[currentIndex]?.id,idx=personalQueue.indexOf(id);if(idx>0)playSong(songs.findIndex(s=>s.id===personalQueue[idx-1]));else if(songs.length)playSong((currentIndex-1+songs.length)%songs.length);}
$('prev-button').onclick=$('full-prev').onclick=previousPersonalTrack;$('next-button').onclick=$('full-next').onclick=nextPersonalTrack;
audio.onended=()=>{if(activeRoom){roomNext(1);return;}nextPersonalTrack();};
const oldOnPlay=audio.onplay,oldOnPause=audio.onpause;audio.onplay=()=>{if(oldOnPlay)oldOnPlay();if('mediaSession'in navigator)navigator.mediaSession.playbackState='playing';updateMediaSession();};audio.onpause=()=>{if(oldOnPause)oldOnPause();if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';};
$('queue-open').onclick=()=>{$('queue-drawer').classList.remove('hidden');renderQueue();};$('queue-close').onclick=()=>$('queue-drawer').classList.add('hidden');$('queue-clear').onclick=()=>{personalQueue=[];saveQueue();renderQueue();};
function updateQueueButtons(){$('shuffle-toggle').textContent=`⤨ Aleatorio: ${shuffleEnabled?'activado':'desactivado'}`;$('shuffle-toggle').classList.toggle('active',shuffleEnabled);$('repeat-toggle').textContent=`↻ Repetir: ${repeatMode==='off'?'desactivado':repeatMode==='all'?'lista':'canción'}`;$('repeat-toggle').classList.toggle('active',repeatMode!=='off');}
$('shuffle-toggle').onclick=()=>{shuffleEnabled=!shuffleEnabled;localStorage.setItem('rpm_shuffle',String(shuffleEnabled));if(shuffleEnabled&&personalQueue.length>1){const current=songs[currentIndex]?.id;personalQueue=personalQueue.filter(id=>id!==current).sort(()=>Math.random()-.5);if(current)personalQueue.unshift(current);saveQueue();renderQueue();}updateQueueButtons();};$('repeat-toggle').onclick=()=>{repeatMode=repeatMode==='off'?'all':repeatMode==='all'?'one':'off';localStorage.setItem('rpm_repeat',repeatMode);updateQueueButtons();};updateQueueButtons();renderQueue();
// Reproduce en cola completa cuando se pulsa play sin cola previamente configurada.
const originalPlayClick=$('play-button').onclick;$('play-button').onclick=$('full-play').onclick=()=>{if(currentIndex<0){if(songs.length)playSong(0);return;}if(audio.paused)audio.play();else audio.pause();};
// Navegación atrás: vuelve a la vista anterior dentro de la aplicación.
function navigateView(v,push=true){if(!v||!$(v+'-view'))return;personalView=v;if(push)history.pushState({rpmView:v},'',`#${v}`);currentCampaignFilter=null;showView(v);if(v==='library')renderSongs();if(v==='admin'&&profile?.role==='admin')refreshAdmin();}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigateView(b.dataset.view));document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>navigateView(b.dataset.go));
history.replaceState({rpmView:'library',rpmRoot:true},'',location.pathname+location.search+'#library');window.addEventListener('popstate',e=>{const v=e.state?.rpmView||'library';navigateView(v,false);if(e.state?.rpmRoot)history.pushState({rpmView:'library',rpmRoot:true},'',location.pathname+location.search+'#library');});
// Mantener cola y metadatos de medios al cambiar de canción desde los controles externos.
audio.addEventListener('loadedmetadata',()=>{if('mediaSession'in navigator&&Number.isFinite(audio.duration))navigator.mediaSession.setPositionState?.({duration:audio.duration,playbackRate:audio.playbackRate,position:audio.currentTime});});
audio.addEventListener('timeupdate',()=>{if('mediaSession'in navigator&&Number.isFinite(audio.duration)&&audio.duration>0)try{navigator.mediaSession.setPositionState?.({duration:audio.duration,playbackRate:audio.playbackRate,position:audio.currentTime});}catch(_){}});

const rpmBaseRefreshSongs=refreshSongs;refreshSongs=async function(){await rpmBaseRefreshSongs();if(typeof renderQueue==='function')renderQueue();};


/* ROLEPLAY MUSIC 4.4 - estructura de biblioteca y cola personal corregida */
(function(){
 const QUEUE_KEY='rpm_personal_queue_v2';
 let queueReady=false;
 try {
   const saved=JSON.parse(localStorage.getItem(QUEUE_KEY) || localStorage.getItem('rpm_personal_queue') || '[]');
   if(Array.isArray(saved)) personalQueue=saved.filter(x=>typeof x==='string');
 } catch(_) { personalQueue=[]; }
 function persistQueue(){
   localStorage.setItem(QUEUE_KEY,JSON.stringify(personalQueue));
   localStorage.setItem('rpm_personal_queue',JSON.stringify(personalQueue));
 }
 window.saveQueue=persistQueue;
 window.queueAdd=function(id){
   if(!songs.some(s=>s.id===id)) return;
   if(personalQueue.includes(id)){toast('Esa canción ya está en «Lista para ahora».');return;}
   personalQueue.push(id);persistQueue();renderQueue();toast('Añadida a «Lista para ahora».');
 };
 window.setQueueFromList=function(list,startIndex){
   const ids=list.map(s=>s.id);
   const start=ids[startIndex];
   if(!start)return;
   let rest=ids.filter(id=>id!==start);
   if(shuffleEnabled)rest=rest.sort(()=>Math.random()-.5);
   personalQueue=[start,...rest];persistQueue();renderQueue();
 };
 window.renderQueue=function(){
   const box=$('queue-list');if(!box)return;box.innerHTML='';
   // No borrar una cola guardada mientras las canciones aún están cargando.
   if(!songs.length){box.innerHTML='<div class="empty-state"><h3>Cargando tu lista…</h3></div>';return;}
   const valid=personalQueue.filter(id=>songs.some(s=>s.id===id));
   if(valid.length!==personalQueue.length){personalQueue=valid;persistQueue();}
   if(!valid.length){box.innerHTML='<div class="empty-state"><div class="empty-icon">♫</div><h3>Tu lista está vacía</h3><p>Añade canciones con «＋ Cola» desde cualquier biblioteca.</p></div>';return;}
   valid.forEach((id,index)=>{
     const song=songs.find(s=>s.id===id);if(!song)return;
     const row=document.createElement('div');row.className='queue-row'+(songs[currentIndex]?.id===id?' playing':'');
     const art=document.createElement('div');art.className='queue-art';if(song.coverUrl)art.style.backgroundImage=`url("${song.coverUrl}")`;else art.textContent='♫';
     const info=document.createElement('button');info.className='queue-track';info.innerHTML=`<strong>${escapeHtml(song.title)}</strong><small>${escapeHtml(song.artist||'')}</small>`;
     info.onclick=()=>playSong(songs.findIndex(s=>s.id===id));
     const up=document.createElement('button');up.textContent='↑';up.title='Mover arriba';up.disabled=index===0;up.onclick=()=>{[personalQueue[index-1],personalQueue[index]]=[personalQueue[index],personalQueue[index-1]];persistQueue();renderQueue();};
     const down=document.createElement('button');down.textContent='↓';down.title='Mover abajo';down.disabled=index===valid.length-1;down.onclick=()=>{[personalQueue[index+1],personalQueue[index]]=[personalQueue[index],personalQueue[index+1]];persistQueue();renderQueue();};
     const remove=document.createElement('button');remove.textContent='×';remove.title='Quitar';remove.onclick=()=>{personalQueue.splice(index,1);persistQueue();renderQueue();};
     row.append(art,info,up,down,remove);box.append(row);
   });
 };
 window.renderSongs=function(){
   const target=$('song-grid');if(!target)return;
   const list=currentCampaignFilter?songs.filter(s=>s.campaign_id===currentCampaignFilter):songs.filter(s=>!s.campaign_id);
   $('library-heading').textContent=currentCampaignFilter?(campaigns.find(c=>c.id===currentCampaignFilter)?.name||'Campaña'):'Canciones sin campaña';
   $('song-count').textContent=`${list.length} ${list.length===1?'canción':'canciones'}`;
   drawSongCards(list,target);
 };
 function drawSongCards(list,grid){
   grid.innerHTML='';
   if(!list.length){grid.innerHTML='<div class="empty-state"><div class="empty-icon">♫</div><h3>No hay canciones aquí todavía</h3><p>Cuando añadáis música sin campaña, aparecerá en este espacio.</p><button class="secondary-button" id="empty-add">＋ Añadir canción</button></div>';const b=$('empty-add');if(b)b.onclick=()=>navigateView('upload');return;}
   list.forEach((song,localIndex)=>{
     const card=document.createElement('article');card.className='song-card';card.dataset.songId=song.id;
     const cover=document.createElement('div');cover.className='song-cover';if(song.coverUrl){cover.style.backgroundImage=`url("${song.coverUrl}")`;cover.style.backgroundSize='cover';cover.style.backgroundPosition='center';}else cover.textContent='♫';
     const h=document.createElement('h3');h.textContent=song.title;const p=document.createElement('p');p.textContent=[song.artist,campaigns.find(c=>c.id===song.campaign_id)?.name].filter(Boolean).join(' · ')||song.description||'Canción de rol';
     const actions=document.createElement('div');actions.className='song-card-actions';
     const play=document.createElement('button');play.className='primary-button';play.textContent='▶ Escuchar';play.onclick=e=>{e.stopPropagation();playSong(songs.findIndex(s=>s.id===song.id));};
     const add=document.createElement('button');add.className='secondary-button';add.textContent='＋ Cola';add.onclick=e=>{e.stopPropagation();queueAdd(song.id);};
     const download=document.createElement('button');download.className='download-button';download.textContent='↓ Descargar';download.title='Descargar canción';download.onclick=e=>{e.stopPropagation();downloadSong(song,download);};
     actions.append(play,add,download);
     if(canEditSong(song)){const edit=document.createElement('button');edit.className='secondary-button';edit.textContent='✎ Editar';edit.title='Editar esta canción';edit.onclick=e=>{e.stopPropagation();editSongAdmin(song);};actions.append(edit);}
     card.append(cover,h,p,actions);
     card.onclick=()=>{playSong(songs.findIndex(s=>s.id===song.id));};
     if(profile?.role==='admin'){const del=document.createElement('button');del.className='card-delete';del.textContent='Eliminar';del.onclick=async e=>{e.stopPropagation();await deleteSong(song);};card.append(del);}
     grid.append(card);
   });
 }
 function renderGeneralLibrary(){const grid=$('general-song-grid');if(!grid)return;$('general-song-count').textContent=`${songs.length} ${songs.length===1?'canción':'canciones'}`;drawSongCards(songs,grid);}
 const baseRefresh=refreshSongs;
 refreshSongs=async function(){await baseRefresh();queueReady=true;renderQueue();renderGeneralLibrary();};
 const baseLoad=loadAll;
 loadAll=async function(){await baseLoad();queueReady=true;renderQueue();renderGeneralLibrary();};
 window.navigateView=function(v,push=true){
   if(!v||!$(v+'-view'))return;
   personalView=v;if(push)history.pushState({rpmView:v},'',`#${v}`);
   if(v!=='library')currentCampaignFilter=null;
   const views=['library','general-library','campaigns','rooms','upload','profile','admin'];
   views.forEach(x=>$(x+'-view')?.classList.toggle('hidden',x!==v));
   document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===v));
   $('page-title').textContent=({'library':'Inicio','general-library':'Biblioteca general','campaigns':'Campañas','rooms':'Salas de escucha','upload':'Añadir canción','profile':'Mi perfil','admin':'Administración'})[v]||'ROLEPLAY MUSIC';
   if(v==='library')renderSongs();
   if(v==='general-library')renderGeneralLibrary();
   if(v==='admin'&&profile?.role==='admin')refreshAdmin();
 };
 document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigateView(b.dataset.view));
 document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>navigateView(b.dataset.go));
 // Las campañas abren la vista de canciones filtrada por su campaign_id.
 const oldRenderCampaigns=renderCampaigns;
 renderCampaigns=function(){oldRenderCampaigns();document.querySelectorAll('.campaign-card button').forEach((b,i)=>{b.onclick=()=>{currentCampaignFilter=campaigns[i]?.id||null;navigateView('library');renderSongs();};});};
 $('queue-clear').onclick=()=>{personalQueue=[];persistQueue();renderQueue();};
 // El siguiente tema siempre respeta la cola personal; nunca salta al catálogo completo.
 window.nextPersonalTrack=function(){
   if(activeRoom){roomNext(1);return;}
   if(repeatMode==='one'&&currentIndex>=0){audio.currentTime=0;audio.play();return;}
   const currentId=songs[currentIndex]?.id;let idx=personalQueue.indexOf(currentId);
   if(idx<0){if(!personalQueue.length){audio.pause();return;}idx=-1;}
   let next=idx+1;
   if(shuffleEnabled&&idx===personalQueue.length-1&&repeatMode==='all'){
     personalQueue=personalQueue.slice().sort(()=>Math.random()-.5);persistQueue();idx=-1;next=0;
   }
   if(next>=personalQueue.length){if(repeatMode==='all'&&personalQueue.length){playSong(songs.findIndex(s=>s.id===personalQueue[0]));return;}audio.pause();return;}
   const nextIndex=songs.findIndex(s=>s.id===personalQueue[next]);if(nextIndex>=0)playSong(nextIndex);else audio.pause();
 };
 window.previousPersonalTrack=function(){
   if(activeRoom){roomNext(-1);return;}
   if(audio.currentTime>3){audio.currentTime=0;return;}
   const idx=personalQueue.indexOf(songs[currentIndex]?.id);
   if(idx>0){const prev=songs.findIndex(s=>s.id===personalQueue[idx-1]);if(prev>=0)playSong(prev);}
   else if(idx===0&&repeatMode==='all'&&personalQueue.length){const last=songs.findIndex(s=>s.id===personalQueue[personalQueue.length-1]);if(last>=0)playSong(last);}
   else audio.currentTime=0;
 };
 $('prev-button').onclick=$('full-prev').onclick=previousPersonalTrack;
 $('next-button').onclick=$('full-next').onclick=nextPersonalTrack;
 audio.onended=()=>{if(activeRoom){roomNext(1);return;}nextPersonalTrack();};
 // Restaurar cola después de que la sesión y las canciones estén disponibles.
 window.addEventListener('storage',e=>{if(e.key===QUEUE_KEY){try{personalQueue=JSON.parse(e.newValue||'[]');renderQueue();}catch(_){}}});
 persistQueue();
})();


/* ROLEPLAY MUSIC 4.4.2 - cola estrictamente manual
   Reproducir una canción nunca debe convertir la biblioteca en una cola. */
(function(){
  const originalPlaySongForManualQueue = playSong;
  playSong = function(index){
    const queueBefore = Array.isArray(personalQueue) ? personalQueue.slice() : [];
    originalPlaySongForManualQueue(index);
    // La reproducción directa solo cambia la canción actual; no la cola.
    if (!activeRoom && Array.isArray(personalQueue)) {
      const changed = personalQueue.length !== queueBefore.length ||
        personalQueue.some((id, i) => id !== queueBefore[i]);
      if (changed) {
        personalQueue = queueBefore;
        if (typeof persistQueue === 'function') persistQueue();
        else if (typeof saveQueue === 'function') saveQueue();
      }
      if (typeof renderQueue === 'function') renderQueue();
    }
  };
  // Esta función antigua permitía reemplazar la cola por una lista completa.
  // Se desactiva: la única forma de añadir temas es pulsar «＋ Cola».
  window.setQueueFromList = function(){
    console.warn('setQueueFromList desactivado: la cola personal se gestiona canción a canción.');
  };
  // Los controles de siguiente/anterior usan únicamente la cola manual.
  window.nextPersonalTrack = function(){
    if (activeRoom) { roomNext(1); return; }
    if (repeatMode === 'one' && currentIndex >= 0) { audio.currentTime = 0; audio.play().catch(()=>{}); return; }
    const currentId = songs[currentIndex]?.id;
    const index = personalQueue.indexOf(currentId);
    const next = index + 1;
    if (next >= personalQueue.length) {
      if (repeatMode === 'all' && personalQueue.length) {
        const first = songs.findIndex(s => s.id === personalQueue[0]);
        if (first >= 0) { playSong(first); return; }
      }
      audio.pause(); return;
    }
    const nextIndex = songs.findIndex(s => s.id === personalQueue[next]);
    if (nextIndex >= 0) playSong(nextIndex); else audio.pause();
  };
  window.previousPersonalTrack = function(){
    if (activeRoom) { roomNext(-1); return; }
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    const index = personalQueue.indexOf(songs[currentIndex]?.id);
    if (index > 0) {
      const previousIndex = songs.findIndex(s => s.id === personalQueue[index - 1]);
      if (previousIndex >= 0) playSong(previousIndex);
    } else if (index === 0 && repeatMode === 'all' && personalQueue.length) {
      const lastIndex = songs.findIndex(s => s.id === personalQueue[personalQueue.length - 1]);
      if (lastIndex >= 0) playSong(lastIndex);
    } else audio.currentTime = 0;
  };
  $('prev-button').onclick = $('full-prev').onclick = window.previousPersonalTrack;
  $('next-button').onclick = $('full-next').onclick = window.nextPersonalTrack;
 const fullDownload=$('full-download');
 if(fullDownload)fullDownload.onclick=()=>{const song=songs[currentIndex];if(song)downloadSong(song,fullDownload);else toast('Primero reproduce una canción.',true);};
  audio.onended = function(){ if (activeRoom) roomNext(1); else window.nextPersonalTrack(); };
})();

/* ROLEPLAY MUSIC 4.5.2 - cache de portadas y sincronización karaoke estable */
(function(){
  // Reutiliza URLs firmadas mientras sigan vigentes para que las portadas
  // no reciban una URL nueva cada vez que se refresca la biblioteca.
  const signedUrlOriginal = signedUrl;
  const imageUrlCache = new Map();
  signedUrl = async function(bucket, path){
    if(!path) return '';
    const key = `${bucket}:${path}`;
    const cached = imageUrlCache.get(key);
    if(cached && cached.expiresAt > Date.now() + 60000) return cached.url;
    const url = await signedUrlOriginal(bucket, path);
    imageUrlCache.set(key, {url, expiresAt: Date.now() + 55 * 60 * 1000});
    return url;
  };

  // Ordena y valida marcas una vez por canción. La posición siempre se calcula
  // con currentTime del elemento de audio (reloj de reproducción), no con timers.
  let karaokeSongId = null;
  let karaokeActiveIndex = -2;
  let karaokeRaf = 0;
  const karaokeCache = new Map();
  function getTimedLines(song){
    if(!song) return [];
    const cached = karaokeCache.get(song.id);
    if(cached && cached.source === song.lyrics_timed) return cached.lines;
    const lines = (Array.isArray(song.lyrics_timed) ? song.lyrics_timed : [])
      .map((line, originalIndex)=>({time:Number(line.time), text:String(line.text ?? ''), originalIndex}))
      .filter(line=>Number.isFinite(line.time) && line.time >= 0 && line.text.trim())
      .sort((a,b)=>a.time-b.time || a.originalIndex-b.originalIndex);
    karaokeCache.set(song.id,{source:song.lyrics_timed,lines});
    return lines;
  }
  const previousKaraokeUpdate = updateKaraoke;
  updateKaraoke = function(){
    if(activeRoom){ previousKaraokeUpdate(); return; }
    const song = songs[currentIndex];
    const box = $('karaoke-lines');
    if(!song || !box) return;
    const lines = getTimedLines(song);
    if(!lines.length){ previousKaraokeUpdate(); return; }
    if(karaokeSongId !== song.id){ karaokeSongId=song.id; karaokeActiveIndex=-2; }
    // Búsqueda binaria: encuentra la última frase cuyo inicio <= tiempo real.
    const t = Number(audio.currentTime) || 0;
    let lo=0, hi=lines.length-1, active=-1;
    while(lo<=hi){
      const mid=(lo+hi)>>1;
      if(t + 0.015 >= lines[mid].time){ active=mid; lo=mid+1; }
      else hi=mid-1;
    }
    const nodes=box.querySelectorAll('.karaoke-line');
    if(nodes.length !== lines.length){
      box.innerHTML=lines.map((line,i)=>`<p class="karaoke-line" data-kline="${i}">${escapeHtml(line.text)}</p>`).join('');
    }
    const currentNodes=box.querySelectorAll('.karaoke-line');
    currentNodes.forEach((el,i)=>{
      el.classList.toggle('current',i===active);
      el.classList.toggle('past',i<active);
      el.classList.toggle('upcoming',i>active);
    });
    if(active !== karaokeActiveIndex){
      karaokeActiveIndex=active;
      if(active>=0 && !audio.paused){
        const activeEl=box.querySelector(`.karaoke-line[data-kline="${active}"]`);
        if(activeEl) activeEl.scrollIntoView({behavior:'smooth',block:'center'});
      }
    }
  };
  // timeupdate cubre reproducción normal y segundo plano; rAF hace más fluida
  // la transición mientras la pestaña está visible. No altera la posición del audio.
  function karaokeFrame(){
    if(audio && !audio.paused && !activeRoom){ updateKaraoke(); karaokeRaf=requestAnimationFrame(karaokeFrame); }
    else karaokeRaf=0;
  }
  audio.addEventListener('play',()=>{ if(!karaokeRaf) karaokeRaf=requestAnimationFrame(karaokeFrame); });
  audio.addEventListener('pause',()=>{ if(karaokeRaf){cancelAnimationFrame(karaokeRaf);karaokeRaf=0;} updateKaraoke(); });
  audio.addEventListener('seeked',updateKaraoke);
  audio.addEventListener('loadedmetadata',updateKaraoke);
  audio.addEventListener('ratechange',updateKaraoke);
  audio.addEventListener('timeupdate',updateKaraoke);
})();

/* ROLEPLAY MUSIC 4.9 - renovación de audio y recuperación de reproducción */
(function(){
  const playSongBeforeFreshAudio = playSong;
  let playRequestId = 0;
  let recoveryInProgress = false;
  const audioUrlCache = new Map();
  async function freshAudioUrl(song, force=false){
    if(!song?.audio_path) throw new Error('No se encuentra el archivo de audio.');
    const cached = audioUrlCache.get(song.id);
    if(!force && cached && cached.expiresAt > Date.now() + 3*60*1000) return cached.url;
    const {data,error} = await db.storage.from('roleplay-audio').createSignedUrl(song.audio_path, 3600);
    if(error) throw error;
    audioUrlCache.set(song.id,{url:data.signedUrl,expiresAt:Date.now()+55*60*1000});
    song.audioUrl=data.signedUrl;
    return data.signedUrl;
  }
  window.rpmFreshAudioUrl = freshAudioUrl;
  async function prefetchNextAudio(index){
    if(activeRoom || !Array.isArray(personalQueue) || !personalQueue.length) return;
    const currentId=songs[index]?.id;
    const queueIndex=personalQueue.indexOf(currentId);
    let nextQueueIndex=queueIndex+1;
    if(nextQueueIndex>=personalQueue.length){
      if(repeatMode!=='all') return;
      nextQueueIndex=0;
    }
    const nextSong=songs.find(item=>item.id===personalQueue[nextQueueIndex]);
    if(!nextSong || nextSong.id===currentId) return;
    try{
      await freshAudioUrl(nextSong, false);
      const cached=getCachedAudioUrl(nextSong);
      if(cached) nextSong.audioUrl=cached;
    }catch(error){ console.debug('No se pudo precargar la siguiente canción:',error); }
  }
  window.rpmPrefetchNextAudio = prefetchNextAudio;
  function getCachedAudioUrl(song){
    const cached = song && audioUrlCache.get(song.id);
    return cached && cached.expiresAt > Date.now() + 3*60*1000 ? cached.url : null;
  }
  playSong = function(index){
    if(activeRoom){ return playSongBeforeFreshAudio(index); }
    if(index<0 || index>=songs.length) return;
    const request=++playRequestId;
    const song=songs[index];
    // Transición síncrona si la pista ya fue precargada: evita esperar red
    // justo cuando Android mantiene la pestaña en segundo plano.
    const cachedUrl=getCachedAudioUrl(song);
    if(cachedUrl){
      song.audioUrl=cachedUrl;
      const result=playSongBeforeFreshAudio(index);
      prefetchNextAudio(index);
      return result;
    }
    // Para inicios manuales o pistas no precargadas, obtener URL primero.
    freshAudioUrl(song, false).then(()=>{
      if(request!==playRequestId) return;
      const result=playSongBeforeFreshAudio(index);
      prefetchNextAudio(index);
      return result;
    }).catch(error=>{
      console.error('No se pudo preparar el audio:',error);
      if(request===playRequestId) toast('No se pudo cargar esta canción. Comprueba tu conexión e inténtalo de nuevo.',true);
    });
  };
  // Si el enlace caduca o el servidor corta la descarga durante una reproducción,
  // solicita un enlace nuevo y reintenta una sola vez para esa canción.
  audio.addEventListener('error',async()=>{
    const song=activeRoom ? currentRoomSong() : songs[currentIndex];
    if(!song || recoveryInProgress || !song.audio_path) return;
    const failedSrc=audio.currentSrc || audio.src;
    if(audio.dataset.recoveredSrc===failedSrc) return;
    recoveryInProgress=true;
    try{
      const url=await freshAudioUrl(song,true);
      if((activeRoom ? currentRoomSong()?.id : songs[currentIndex]?.id)!==song.id) return;
      audio.dataset.recoveredSrc=failedSrc;
      const position=Number(audio.currentTime)||0;
      audio.src=url;
      audio.load();
      await new Promise((resolve,reject)=>{
        const ok=()=>{cleanup();resolve();};
        const bad=()=>{cleanup();reject(new Error('El audio sigue sin estar disponible.'));};
        const cleanup=()=>{audio.removeEventListener('canplay',ok);audio.removeEventListener('error',bad);};
        audio.addEventListener('canplay',ok,{once:true});audio.addEventListener('error',bad,{once:true});
      });
      if(position>0 && Number.isFinite(audio.duration)) audio.currentTime=Math.min(position,audio.duration);
      await audio.play();
    }catch(error){console.error('Falló la recuperación del audio:',error);toast('No se ha podido recuperar el audio. Prueba a pasar a la siguiente canción.',true);}
    finally{recoveryInProgress=false;}
  });
  // Evita acumular eventos de error antiguos al cambiar de pista.
  audio.addEventListener('loadstart',()=>{delete audio.dataset.recoveredSrc;});
})();


/* ROLEPLAY MUSIC 4.9.1 - transicion movil con pantalla bloqueada */
(function(){
  let endedTransitionPending=false;
  let endedSongId=null;
  const originalPlay=audio.play.bind(audio);
  // Mantener la precarga activa también cuando la canción se inicia desde controles externos.
  audio.addEventListener('playing',()=>{
    endedTransitionPending=false;
    if(!activeRoom && currentIndex>=0) {
      const id=songs[currentIndex]?.id;
      if(id!==endedSongId) endedSongId=null;
    }
  });
  // El evento ended es el disparador principal. El guard evita dobles saltos
  // si el navegador móvil emite eventos repetidos al volver de segundo plano.
  audio.onended=null;
  audio.addEventListener('ended',()=>{
    if(endedTransitionPending) return;
    endedTransitionPending=true;
    endedSongId=activeRoom ? currentRoomSong()?.id : songs[currentIndex]?.id;
    if(activeRoom){ roomNext(1); return; }
    if(typeof window.nextPersonalTrack==='function') window.nextPersonalTrack();
  });
  // Mantener el estado de Media Session actualizado para Android y la pantalla
  // de bloqueo, incluyendo la siguiente pista ya preparada en caché.
  audio.addEventListener('loadedmetadata',()=>{
    if('mediaSession' in navigator){
      try{
        navigator.mediaSession.playbackState=audio.paused?'paused':'playing';
        if(Number.isFinite(audio.duration)&&audio.duration>0) navigator.mediaSession.setPositionState?.({duration:audio.duration,playbackRate:audio.playbackRate,position:audio.currentTime});
      }catch(_){}
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible' && !audio.paused && !activeRoom && currentIndex>=0){
      // Al volver a primer plano, renueva/prepara la siguiente URL si hace falta.
      try{ window.rpmPrefetchNextAudio?.(currentIndex); }catch(_){}
    }
  });
})();


/* ROLEPLAY MUSIC 4.9.5 — coordinador de salas, cola y sincronización */
(function(){
  // Evita que cada participante intente avanzar la misma sala al terminar
  // una canción. El anfitrión (creador) es el único que publica el siguiente tema.
  const baseRoomNext = roomNext;
  let roomAutoAdvanceLock = false;
  let roomLastAutoAdvanceKey = '';
  let roomLastStateSignature = '';
  let roomDeletedHandled = false;

  roomNext = async function(direction=1, automatic=false){
    if(!activeRoom) return;
    if(!automatic && activeRoom.created_by !== session?.user?.id){
      toast('El anfitrión controla los cambios de canción de esta sala.', true);
      return;
    }
    if(automatic){
      if(activeRoom.created_by !== session?.user?.id) return;
      const key = `${activeRoom.id}:${activeRoom.current_song_id || ''}`;
      if(roomAutoAdvanceLock || roomLastAutoAdvanceKey===key) return;
      roomAutoAdvanceLock=true;
      roomLastAutoAdvanceKey=key;
      try { await baseRoomNext(direction); }
      catch(error){ roomLastAutoAdvanceKey=''; console.error('Error avanzando sala:',error); }
      finally { roomAutoAdvanceLock=false; }
      return;
    }
    return baseRoomNext(direction);
  };

  // El evento DELETE se registra en la propia creación del canal (antes de subscribe).
  // No re-aplicar el mismo estado recibido: evita múltiples llamadas a play()
  // y pequeños saltos de posición por ecos/repeticiones de Realtime.
  const oldApplyRemoteRoomState = applyRemoteRoomState;
  applyRemoteRoomState = async function(state){
    if(!state || !activeRoom || state.id!==activeRoom.id) return;
    const signature = [
      state.id, state.current_song_id, state.is_playing,
      Math.round(Number(state.position_seconds||0)),
      state.updated_at || ''
    ].join('|');
    if(signature===roomLastStateSignature) return;
    roomLastStateSignature=signature;
    return oldApplyRemoteRoomState(state);
  };

  // Realtime puede entregar eventos antiguos tras reconectar. Al reconectar,
  // se consulta la fila actual en vez de reproducir un payload obsoleto.
  const oldRoomChannelSubscribe = roomChannel;
  document.addEventListener('visibilitychange',async()=>{
    if(document.visibilityState!=='visible' || !activeRoom) return;
    try{
      const {data,error}=await db.from('rooms').select('*').eq('id',activeRoom.id).maybeSingle();
      if(error) throw error;
      if(!data){
        if(roomDeletedHandled) return;
        roomDeletedHandled=true;
        if(roomHeartbeat){clearInterval(roomHeartbeat);roomHeartbeat=null;}
        if(roomChannel){await db.removeChannel(roomChannel);roomChannel=null;}
        activeRoom=null;audio.pause();delete audio.dataset.roomSongId;
        $('active-room').classList.add('hidden');$('rooms-empty').classList.remove('hidden');
        toast('Esta sala ya no está disponible.');
        return;
      }
      roomLastStateSignature='';
      await applyRemoteRoomState(data);
    }catch(error){console.debug('No se pudo revalidar la sala:',error);}
  });

  // Un solo coordinador para los finales de canción. Los listeners históricos
  // siguen llamando roomNext(1), que ahora aplica la regla de anfitrión.
  audio.addEventListener('ended',()=>{
    if(activeRoom && activeRoom.created_by!==session?.user?.id){
      $('room-sync-status').textContent='Esperando al anfitrión…';
    }
  });

  // Indicador visual discreto de sincronización y sala activa.
  if(!document.getElementById('rpm-polish-495')){
    const style=document.createElement('style');
    style.id='rpm-polish-495';
    style.textContent=`
      #active-room{border:1px solid rgba(190,145,255,.28);border-radius:22px;box-shadow:0 14px 44px rgba(0,0,0,.22),inset 0 1px rgba(255,255,255,.04)}
      .room-song-row{transition:background .18s ease,border-color .18s ease,transform .18s ease}
      .room-song-row:hover{transform:translateY(-1px);border-color:rgba(202,164,255,.5)}
      .room-song-row.selected{background:rgba(178,130,255,.13);border-color:rgba(202,164,255,.58)}
      #room-sync-status{font-size:.78rem;letter-spacing:.035em}
      #queue-list .queue-row.playing{background:rgba(178,130,255,.12);border-color:rgba(202,164,255,.45)}
      @media(max-width:640px){
        #active-room{border-radius:16px;padding:14px}
        .room-song-row{min-height:58px}
        #room-playlist{max-height:48vh;overflow:auto;overscroll-behavior:contain}
        #queue-list{max-height:55vh;overflow:auto;overscroll-behavior:contain}
      }`;
    document.head.appendChild(style);
  }
})();


/* ============================================================
   ROLEPLAY MUSIC V5 — EXPERIENCE & RELIABILITY LAYER
   Conserva el backend y los permisos existentes; mejora la capa
   de navegación, catálogo, controles y sincronización visual.
   ============================================================ */
(function(){
  'use strict';
  const search=$('rpm-global-search'), sort=$('rpm-sort');
  if(!search || !sort) return;
 let query='', sortMode='recent', searchRefreshTimer=null, lastLiveRefresh=0;
  const catalogGrids=()=>[$('song-grid'),$('general-song-grid')].filter(Boolean);
  const campaignGrid=$('campaign-grid');
  const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
  function applySearch(){
    const q=norm(query);
    [...catalogGrids(),campaignGrid].filter(Boolean).forEach(grid=>{
      const cards=[...grid.children].filter(el=>el.classList.contains('song-card')||el.classList.contains('campaign-card'));
      let shown=0;
      cards.forEach(card=>{const match=!q||norm(card.textContent).includes(q);card.hidden=!match;if(match)shown++;});
      let empty=grid.querySelector('.rpm-no-results');
      if(q && cards.length && !shown){
        if(!empty){empty=document.createElement('div');empty.className='rpm-no-results';empty.innerHTML='<span>⌕</span><strong>No encontramos coincidencias</strong><small>Prueba con otro título, personaje o campaña.</small>';grid.append(empty);}
        empty.hidden=false;
      }else if(empty)empty.hidden=true;
    });
  }
  function applySort(){
    catalogGrids().forEach(grid=>{
      const cards=[...grid.querySelectorAll(':scope > .song-card')];
      cards.sort((a,b)=>{
        const at=a.querySelector('h3')?.textContent||'', bt=b.querySelector('h3')?.textContent||'';
        if(sortMode==='recent')return songs.findIndex(s=>s.id===a.dataset.songId)-songs.findIndex(s=>s.id===b.dataset.songId);
        if(sortMode==='title')return at.localeCompare(bt,'es',{sensitivity:'base'});
        const aa=songs.find(s=>s.id===a.dataset.songId)?.artist||'';
        const ba=songs.find(s=>s.id===b.dataset.songId)?.artist||'';
        return aa.localeCompare(ba,'es',{sensitivity:'base'})||at.localeCompare(bt,'es',{sensitivity:'base'});
      });
      cards.forEach(card=>grid.append(card));
    });
  }
  function refreshCatalog(){applySort();applySearch();}
  search.addEventListener('input',()=>{query=search.value.trim();applySearch();});
  sort.addEventListener('change',()=>{sortMode=sort.value;applySort();applySearch();});
  search.addEventListener('keydown',e=>{if(e.key==='Escape'){search.value='';query='';applySearch();search.blur();}});
  document.addEventListener('keydown',e=>{
    const target=e.target;
    const typing=target && (target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName));
    if(e.key==='/'&&!typing&&!e.ctrlKey&&!e.metaKey){e.preventDefault();search.focus();return;}
  });
  const observer=new MutationObserver(()=>{if(liveRefreshTimer)clearTimeout(liveRefreshTimer);liveRefreshTimer=setTimeout(()=>{applySearch();},60);});
  [...catalogGrids(),campaignGrid].filter(Boolean).forEach(grid=>observer.observe(grid,{childList:true,subtree:false}));
  const originalRenderSongs=renderSongs;
  renderSongs=function(){originalRenderSongs();applySearch();};
  const originalRenderCampaigns=renderCampaigns;
  renderCampaigns=function(){originalRenderCampaigns();applySearch();};
  const originalLoadAll=loadAll;
  loadAll=async function(){await originalLoadAll();applySearch();};

  // El volumen corrupto o vacío nunca debe contaminar el elemento de audio.
  const storedVolume=Number(localStorage.getItem('roleplay_music_volume'));
  if(!Number.isFinite(storedVolume)) setVolume(.8);
  else setVolume(Math.max(0,Math.min(1,storedVolume)));

  // Atajos discretos: funcionan fuera de campos de texto y no interfieren
  // con el editor de letras ni con formularios.
  document.addEventListener('keydown',e=>{
    const el=e.target, typing=el&&(el.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(el.tagName));
    if(typing||e.altKey||e.ctrlKey||e.metaKey) return;
    if(e.code==='Space'){
      if(e.repeat)return;
      e.preventDefault();
      if(activeRoom) roomToggle();
      else if(currentIndex<0){if(songs.length)playSong(0);}
      else if(audio.paused)audio.play().catch(()=>{});else audio.pause();
    }else if(e.key==='ArrowRight'&&audio.src){e.preventDefault();audio.currentTime=Math.min(audio.duration||Infinity,audio.currentTime+5);}
    else if(e.key==='ArrowLeft'&&audio.src){e.preventDefault();audio.currentTime=Math.max(0,audio.currentTime-5);}
    else if(e.key.toLowerCase()==='n'){e.preventDefault();if(activeRoom)roomNext(1);else window.nextPersonalTrack?.();}
    else if(e.key.toLowerCase()==='p'){e.preventDefault();if(activeRoom)roomNext(-1);else window.previousPersonalTrack?.();}
    else if(e.key.toLowerCase()==='q'){e.preventDefault();$('queue-drawer').classList.toggle('hidden');renderQueue();}
  });

  // Sincroniza la etiqueta de reproducción de la pestaña y el reproductor
  // del sistema cuando el navegador soporta Media Session.
  audio.addEventListener('play',()=>{document.title=(songs[currentIndex]?.title||'Reproduciendo')+' · ROLEPLAY MUSIC';});
  audio.addEventListener('pause',()=>{document.title='ROLEPLAY MUSIC · Cada historia merece su canción';});
  audio.addEventListener('ended',()=>{document.title='ROLEPLAY MUSIC · Cada historia merece su canción';});

  // Realtime opcional para biblioteca/campañas. Si las tablas no están en la
  // publicación Realtime del proyecto, la app sigue funcionando con normalidad.
  // ===== REALTIME OPTIMIZADO =====

// ===== REALTIME OPTIMIZADO =====

let libraryRealtimeChannel = null;
let songsDirty = false;
let campaignsDirty = false;
let liveRefreshTimer = null;

function scheduleLiveRefresh(table){

  if(table === 'songs') songsDirty = true;
  if(table === 'campaigns') campaignsDirty = true;

  // Si la pestaña está oculta, esperamos a que vuelva a abrirse
  if(document.visibilityState !== 'visible') return;

  if(liveRefreshTimer) clearTimeout(liveRefreshTimer);

  liveRefreshTimer = setTimeout(async()=>{

    liveRefreshTimer = null;

    const refreshSongsNow = songsDirty;
    const refreshCampaignsNow = campaignsDirty;

    songsDirty = false;
    campaignsDirty = false;

    try{

      const tasks = [];

      if(refreshSongsNow){
        tasks.push(refreshSongs());
      }

      if(refreshCampaignsNow){
        tasks.push(refreshCampaigns());
      }

      await Promise.all(tasks);

      if(refreshCampaignsNow && !refreshSongsNow){
        renderSongs();
      }

      if(typeof applySearch === 'function'){
        applySearch();
      }

    }catch(err){

      console.debug('Actualización en directo no disponible:',err);

      if(refreshSongsNow) songsDirty = true;
      if(refreshCampaignsNow) campaignsDirty = true;

    }

  },500);
}

function startLibraryRealtime(){

  if(!db || libraryRealtimeChannel) return;

  try{

    libraryRealtimeChannel = db.channel('rpm-v5-library-live')

      .on(
        'postgres_changes',
        {
          event:'*',
          schema:'public',
          table:'songs'
        },
        ()=>scheduleLiveRefresh('songs')
      )

      .on(
        'postgres_changes',
        {
          event:'*',
          schema:'public',
          table:'campaigns'
        },
        ()=>scheduleLiveRefresh('campaigns')
      )

      .subscribe(status=>{

        if(status === 'SUBSCRIBED'){
          console.info('ROLEPLAY MUSIC: biblioteca en directo');
        }

      });

  }catch(err){

    console.debug('Realtime de biblioteca no disponible:',err);

  }

}

document.addEventListener('visibilitychange',()=>{

  if(document.visibilityState !== 'visible') return;

  if(songsDirty){
    scheduleLiveRefresh('songs');
  }

  if(campaignsDirty){
    scheduleLiveRefresh('campaigns');
  }

});
  if(db){
    db.auth.getSession().then(({data})=>{if(data?.session)startLibraryRealtime();}).catch(()=>{});
    db.auth.onAuthStateChange((_event,nextSession)=>{if(nextSession)startLibraryRealtime();});
  }

  // Los elementos con aspecto de botón también se pueden activar con teclado.
  ['player-cover','player-title','player-artist'].forEach(id=>{
    const el=$(id);if(!el)return;
    el.setAttribute('tabindex','0');
    el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openFullPlayer();}});
  });
  $('queue-drawer').addEventListener('click',e=>{if(e.target===$('queue-drawer'))$('queue-drawer').classList.add('hidden');});
  const baseNavigate=window.navigateView;
  if(typeof baseNavigate==='function')window.navigateView=function(v,push=true){baseNavigate(v,push);if(v==='library'||v==='general-library'||v==='campaigns')applySearch();};
  window.addEventListener('pageshow',()=>{applySearch();});
  refreshCatalog();
})();
/* ===== CARGA DE LETRAS BAJO DEMANDA ===== */
(function(){
  const lyricsPending = new Map();

  async function loadSongLyrics(song){
    if(!song || song.lyricsLoaded) return song;

    // Evita solicitudes duplicadas si varias partes de la app
    // intentan cargar la letra de la misma canción.
    if(lyricsPending.has(song.id)){
      return lyricsPending.get(song.id);
    }

    const request = (async()=>{
      const {data,error}=await db.from('songs')
        .select('lyrics,lyrics_timed')
        .eq('id',song.id)
        .single();

      if(error) throw error;

      song.lyrics=data?.lyrics||null;
      song.lyrics_timed=data?.lyrics_timed||null;
      song.lyricsLoaded=true;

      return song;
    })();

    lyricsPending.set(song.id,request);

    try{
      return await request;
    }finally{
      lyricsPending.delete(song.id);
    }
  }

  // Karaoke del reproductor personal
  const originalRenderKaraoke = renderKaraoke;

  renderKaraoke = function(){
    const song=songs[currentIndex];

    if(!song){
      originalRenderKaraoke();
      return;
    }

    if(song.lyricsLoaded){
      originalRenderKaraoke();
      return;
    }

    $('karaoke-lines').innerHTML=
      '<p class="karaoke-placeholder">Cargando letra…</p>';

    loadSongLyrics(song)
      .then(()=>{
        // Solo actualizar si sigue siendo la canción actual
        if(songs[currentIndex]?.id===song.id){
          originalRenderKaraoke();
        }
      })
      .catch(err=>{
        console.warn('No se pudo cargar la letra:',err);

        if(songs[currentIndex]?.id===song.id){
          $('karaoke-lines').innerHTML=
            '<p class="karaoke-placeholder">No se pudo cargar la letra.</p>';
        }
      });
  };

  // Karaoke de salas sincronizadas
  const originalRenderRoomKaraoke = renderRoomKaraoke;

  renderRoomKaraoke = function(song){
    if(!song){
      originalRenderRoomKaraoke(song);
      return;
    }

    if(song.lyricsLoaded){
      originalRenderRoomKaraoke(song);
      return;
    }

    $('karaoke-lines').innerHTML=
      '<p class="karaoke-placeholder">Cargando letra…</p>';

    loadSongLyrics(song)
      .then(()=>{
        if(activeRoom && currentRoomSong()?.id===song.id){
          originalRenderRoomKaraoke(song);
        }
      })
      .catch(err=>{
        console.warn('No se pudo cargar la letra de la sala:',err);

        if(activeRoom && currentRoomSong()?.id===song.id){
          $('karaoke-lines').innerHTML=
            '<p class="karaoke-placeholder">No se pudo cargar la letra.</p>';
        }
      });
  };

})();
/* ===== PORTADAS BAJO DEMANDA ===== */
(function(){

  if(!('IntersectionObserver' in window)) return;

  const originalRenderSongs = renderSongs;
  let coverObserver = null;

  function setupLazyCovers(){

    if(coverObserver){
      coverObserver.disconnect();
    }

    coverObserver = new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(!entry.isIntersecting) return;

        const cover = entry.target;
        coverObserver.unobserve(cover);

        const songId = cover.dataset.songId;
        const song = songs.find(s=>s.id===songId);

        if(!song || !song.cover_path) return;

        if(song.coverUrl){
          cover.style.backgroundImage=`url("${song.coverUrl}")`;
          cover.style.backgroundSize='cover';
          cover.textContent='';
          return;
        }

        signedUrl('roleplay-covers',song.cover_path)
          .then(url=>{
            song.coverUrl=url;

            cover.style.backgroundImage=`url("${url}")`;
            cover.style.backgroundSize='cover';
            cover.textContent='';
          })
          .catch(error=>{
            console.warn('No se pudo cargar la portada:',error);
          });
      });
    },{
      root:null,
      rootMargin:'200px',
      threshold:0
    });

    const list=currentCampaignFilter
      ? songs.filter(s=>s.campaign_id===currentCampaignFilter)
      : songs;

    const cards=[...$('song-grid').children]
      .filter(el=>el.classList.contains('song-card'));

    cards.forEach((card,index)=>{
      const song=list[index];
      const cover=card.querySelector('.song-cover');

      if(!song || !cover || !song.cover_path) return;

      cover.dataset.songId=song.id;

      if(song.coverUrl){
        cover.style.backgroundImage=`url("${song.coverUrl}")`;
        cover.style.backgroundSize='cover';
        cover.textContent='';
      }else{
        cover.textContent='♫';
        coverObserver.observe(cover);
      }
    });
  }

  renderSongs=function(){
    originalRenderSongs();
    setupLazyCovers();
  };

})();
/* ===== PORTADAS DE CAMPAÑAS BAJO DEMANDA ===== */
(function(){

  if(!('IntersectionObserver' in window)) return;

  let campaignCoverObserver=null;

  function observeCampaignCovers(){

    if(campaignCoverObserver){
      campaignCoverObserver.disconnect();
    }

    campaignCoverObserver=new IntersectionObserver(entries=>{

      entries.forEach(entry=>{

        if(!entry.isIntersecting)return;

        const cover=entry.target;

        campaignCoverObserver.unobserve(cover);

        const campaignId=cover.dataset.campaignId;
        const campaign=campaigns.find(c=>c.id===campaignId);

        if(!campaign || !campaign.cover_path)return;

        if(campaign.coverUrl){
          cover.style.backgroundImage=`url("${campaign.coverUrl}")`;
          cover.style.backgroundSize='cover';
          cover.textContent='';
          return;
        }

        signedUrl('roleplay-covers',campaign.cover_path)
          .then(url=>{

            campaign.coverUrl=url;

            cover.style.backgroundImage=`url("${url}")`;
            cover.style.backgroundSize='cover';
            cover.textContent='';

          })
          .catch(error=>{
            console.warn('No se pudo cargar la portada de campaña:',error);
          });

      });

    },{
      root:null,
      rootMargin:'200px',
      threshold:0
    });

    const cards=[...$('campaign-grid').children]
      .filter(el=>el.classList.contains('campaign-card'));

    cards.forEach((card,index)=>{

      const campaign=campaigns[index];
      const cover=card.querySelector('.campaign-cover');

      if(!campaign || !cover || !campaign.cover_path)return;

      cover.dataset.campaignId=campaign.id;

      if(campaign.coverUrl){
        cover.style.backgroundImage=`url("${campaign.coverUrl}")`;
        cover.style.backgroundSize='cover';
        cover.textContent='';
      }else{
        cover.textContent='▣';
        campaignCoverObserver.observe(cover);
      }

    });

  }

  const originalRenderCampaigns=renderCampaigns;

  renderCampaigns=function(){
    originalRenderCampaigns();
    observeCampaignCovers();
  };

})();
/* ===== FIX PORTADAS: BIBLIOTECA + BIBLIOTECA GENERAL + REPRODUCTOR ===== */
(function(){
  const pendingCovers=new Map();
  function getCoverUrl(song){
    if(!song||!song.cover_path)return Promise.resolve('');
    if(song.coverUrl)return Promise.resolve(song.coverUrl);
    if(pendingCovers.has(song.id))return pendingCovers.get(song.id);
    const task=signedUrl('roleplay-covers',song.cover_path).then(url=>{song.coverUrl=url;return url;}).finally(()=>pendingCovers.delete(song.id));
    pendingCovers.set(song.id,task);return task;
  }
  function applyCover(el,url){if(!el||!url)return;el.style.backgroundImage=`url(\"${url}\")`;el.style.backgroundSize='cover';el.style.backgroundPosition='center';el.textContent='';}
  let observer;
  function watchGrid(gridId){
    const grid=$(gridId);if(!grid)return;
    if(observer)observer.disconnect();
    observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
      if(!entry.isIntersecting)return;observer.unobserve(entry.target);
      const id=entry.target.dataset.songId;const song=songs.find(x=>x.id===id);if(!song)return;
      getCoverUrl(song).then(url=>applyCover(entry.target,url)).catch(err=>console.warn('Portada canción:',err));
    }),{root:null,rootMargin:'250px',threshold:0});
    grid.querySelectorAll('.song-card').forEach(card=>{
      const cover=card.querySelector('.song-cover');if(!cover)return;
      const songId=card.dataset.songId||cover.dataset.songId;
      if(songId)cover.dataset.songId=songId;
      const song=songs.find(x=>x.id===cover.dataset.songId);if(!song||!song.cover_path)return;
      if(song.coverUrl)applyCover(cover,song.coverUrl);else{cover.textContent='♫';observer.observe(cover);}
    });
  }
  const oldRenderSongsFix=renderSongs;
  renderSongs=function(){oldRenderSongsFix();watchGrid('song-grid');};
  if(typeof renderGeneralLibrary==='function'){
    const oldRenderGeneralFix=renderGeneralLibrary;
    renderGeneralLibrary=function(){oldRenderGeneralFix();watchGrid('general-song-grid');};
  }
  // También asigna la portada al reproductor si se inicia la canción antes de que la tarjeta la cargue.
  const oldPlaySongFix=playSong;
  playSong=function(i){oldPlaySongFix(i);const song=songs[i];if(!song||!song.cover_path)return;getCoverUrl(song).then(url=>{
    if(songs[currentIndex]?.id!==song.id)return;
    applyCover($('player-cover'),url);applyCover($('full-cover'),url);
    const mini=$('mini-cover');if(mini)applyCover(mini,url);
    if('mediaSession'in navigator)navigator.mediaSession.metadata=new MediaMetadata({title:song.title,artist:song.artist||'',album:'ROLEPLAY MUSIC',artwork:url?[{src:url,sizes:'512x512',type:'image/jpeg'}]:[]});
  }).catch(err=>console.warn('No se pudo cargar portada del reproductor:',err));};
})();

/* ===== FIX DEFINITIVO PORTADAS + CACHE URL TEMPORALES ===== */
(function(){
  const coverRequests = new Map();
  const coverObservers = new Map();
  const audioRequests = new Map();
  const audioSessionCache = new Map();
  const COVER_TTL = 55*60*1000;
  const AUDIO_TTL = 55*60*1000;

  function coverFor(song){
    if(!song || !song.cover_path) return Promise.resolve('');
    if(song.coverUrl) return Promise.resolve(song.coverUrl);
    if(coverRequests.has(song.id)) return coverRequests.get(song.id);
    const request=signedUrl('roleplay-covers',song.cover_path)
      .then(url=>{song.coverUrl=url;return url;})
      .finally(()=>coverRequests.delete(song.id));
    coverRequests.set(song.id,request);
    return request;
  }
  function paintCover(el,url){
    if(!el||!url)return;
    el.style.backgroundImage=`url("${url}")`;
    el.style.backgroundSize='cover';
    el.style.backgroundPosition='center';
    el.style.backgroundRepeat='no-repeat';
    el.textContent='';
    el.dataset.coverLoaded='true';
  }
  function observeGrid(gridId, songList){
    const grid=$(gridId);if(!grid)return;
    let observer=coverObservers.get(gridId);
    if(!observer){
      observer=new IntersectionObserver(entries=>{
        entries.forEach(entry=>{
          if(!entry.isIntersecting)return;
          const el=entry.target;observer.unobserve(el);
          const song=songs.find(x=>x.id===el.dataset.songId);
          if(!song)return;
          coverFor(song).then(url=>paintCover(el,url)).catch(err=>{
            console.error('Error cargando portada',song.title,song.cover_path,err);
            el.textContent='♫';
          });
        });
      },{root:null,rootMargin:'300px',threshold:0});
      coverObservers.set(gridId,observer);
    }
    [...grid.querySelectorAll('.song-card')].forEach((card,index)=>{
      const song=songList[index];
      const el=card.querySelector('.song-cover');
      if(!song||!el)return;
      card.dataset.songId=song.id;
      el.dataset.songId=song.id;
      if(song.coverUrl)paintCover(el,song.coverUrl);
      else if(song.cover_path){el.textContent='♫';observer.observe(el);}
      else {el.textContent='♫';}
    });
  }
  const previousRenderSongs=renderSongs;
  renderSongs=function(){previousRenderSongs();const list=currentCampaignFilter?songs.filter(s=>s.campaign_id===currentCampaignFilter):songs;observeGrid('song-grid',list);};
  if(typeof renderGeneralLibrary==='function'){
    const previousGeneral=renderGeneralLibrary;
    renderGeneralLibrary=function(){previousGeneral();observeGrid('general-song-grid',songs);};
  }

  // Al abrir el reproductor, obtiene la portada aunque la tarjeta no haya entrado en pantalla.
  const previousPlaySong=playSong;
  playSong=function(i){
    previousPlaySong(i);
    const song=songs[i];if(!song||!song.cover_path)return;
    coverFor(song).then(url=>{
      if(songs[currentIndex]?.id!==song.id)return;
      paintCover($('player-cover'),url);paintCover($('full-cover'),url);
      const mini=$('mini-cover');if(mini)paintCover(mini,url);
    }).catch(err=>console.error('Portada del reproductor:',err));
  };

  // Deduplica la obtención de URL firmada del audio y conserva la URL temporal en memoria.
  const previousFreshAudio=window.rpmFreshAudioUrl;
  if(typeof previousFreshAudio==='function'){
    window.rpmFreshAudioUrl=async function(song,force=false){
      if(!song?.audio_path)return '';
      const cached=audioSessionCache.get(song.id);
      if(!force&&cached&&cached.expires>Date.now()+3*60*1000){song.audioUrl=cached.url;return cached.url;}
      if(audioRequests.has(song.id))return audioRequests.get(song.id);
      const request=previousFreshAudio(song,force).then(url=>{
        audioSessionCache.set(song.id,{url,expires:Date.now()+AUDIO_TTL});
        song.audioUrl=url;return url;
      }).finally(()=>audioRequests.delete(song.id));
      audioRequests.set(song.id,request);return request;
    };
    const oldPlay=playSong;
    playSong=function(i){
      if(activeRoom)return oldPlay(i);
      const song=songs[i];if(!song)return;
      const cached=audioSessionCache.get(song.id);
      if(cached&&cached.expires>Date.now()+3*60*1000){song.audioUrl=cached.url;return oldPlay(i);}
      window.rpmFreshAudioUrl(song,false).then(()=>oldPlay(i)).catch(err=>{
        console.error('No se pudo reutilizar/preparar URL de audio:',err);
        toast('No se pudo cargar esta canción. Comprueba tu conexión e inténtalo de nuevo.',true);
      });
    };
  }
  // Reaplica el observador después de cargas/actualizaciones de catálogo.
  setTimeout(()=>{observeGrid('song-grid',currentCampaignFilter?songs.filter(s=>s.campaign_id===currentCampaignFilter):songs);observeGrid('general-song-grid',songs);},300);
})();


/* ===== FIX FINAL: carga inicial de portadas sin interferencias entre grids ===== */
(function(){
  const urlPromises = new Map();
  const observers = new Map();

  function coverUrl(song){
    if(!song || !song.cover_path) return Promise.resolve('');
    if(song.coverUrl) return Promise.resolve(song.coverUrl);
    if(urlPromises.has(song.id)) return urlPromises.get(song.id);
    const p = signedUrl('roleplay-covers', song.cover_path)
      .then(url => { song.coverUrl = url; return url; })
      .finally(() => urlPromises.delete(song.id));
    urlPromises.set(song.id,p);
    return p;
  }

  function paint(el,url){
    if(!el || !url) return;
    el.style.backgroundImage = `url("${url}")`;
    el.style.backgroundSize = 'cover';
    el.style.backgroundPosition = 'center';
    el.style.backgroundRepeat = 'no-repeat';
    el.textContent = '';
    el.dataset.coverLoaded = '1';
  }

  function observeGrid(gridId){
    const grid=$(gridId);
    if(!grid) return;
    let io=observers.get(gridId);
    if(!io){
      io=new IntersectionObserver(entries=>{
        for(const entry of entries){
          if(!entry.isIntersecting) continue;
          const el=entry.target;
          io.unobserve(el);
          const song=songs.find(s=>s.id===el.dataset.songId);
          if(!song || !song.cover_path) continue;
          coverUrl(song).then(url=>paint(el,url)).catch(err=>{
            console.warn('[Portadas] Falló carga inicial:',song.title,err);
            el.textContent='♫';
            // Reintento cuando se vuelva a renderizar la biblioteca.
            el.dataset.coverLoaded='error';
          });
        }
      },{root:null,rootMargin:'350px 0px',threshold:0});
      observers.set(gridId,io);
    }

    grid.querySelectorAll('.song-card').forEach(card=>{
      const cover=card.querySelector('.song-cover');
      if(!cover) return;
      const id=card.dataset.songId || cover.dataset.songId;
      if(!id) return;
      cover.dataset.songId=id;
      const song=songs.find(s=>s.id===id);
      if(!song || !song.cover_path) { cover.textContent='♫'; return; }
      if(song.coverUrl) paint(cover,song.coverUrl);
      else if(cover.dataset.coverLoaded!=='1') {
        cover.textContent='♫';
        io.observe(cover);
      }
    });
  }

  // Cada biblioteca mantiene su propio IntersectionObserver.
  const priorRenderSongs=renderSongs;
  renderSongs=function(){
    priorRenderSongs();
    observeGrid('song-grid');
  };
  const priorRenderGeneral=renderGeneralLibrary;
  renderGeneralLibrary=function(){
    priorRenderGeneral();
    observeGrid('general-song-grid');
  };

  // Inicializa también si la vista ya está montada cuando se ejecuta este parche.
  function scan(){
    observeGrid('song-grid');
    observeGrid('general-song-grid');
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',scan,{once:true});
  else scan();
  setTimeout(scan,300);
  setTimeout(scan,1200);

  // Al abrir/reproducir una canción, pinta la portada en el reproductor.
  const priorPlay=playSong;
  playSong=function(i){
    priorPlay(i);
    const song=songs[i];
    if(!song || !song.cover_path) return;
    coverUrl(song).then(url=>{
      if(songs[currentIndex]?.id!==song.id) return;
      paint($('player-cover'),url);
      paint($('full-cover'),url);
      const mini=$('mini-cover');
      if(mini) paint(mini,url);
    }).catch(err=>console.warn('[Portadas] reproductor:',err));
  };
})();
