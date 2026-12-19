import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ChevronRight,Download,Images,X} from 'lucide-react';
import {availableSiteBytes,backupStatus,formatPhotoBytes,photoUsage} from './photo-usage.js';
import './photo-storage.css';

export function PhotoStorage({places,onOpenPlace,onBackup,lastBackupAt,storageMode,busy,open,setOpen,storageError}){
 const [available,setAvailable]=useState(null);
 const trigger=useRef(null),closeButton=useRef(null);
 const hasPhotos=useMemo(()=>places.some(p=>p.photos?.length||p.visitReports?.some(v=>v.photos?.length)),[places]);
 const usage=useMemo(()=>open?photoUsage(places):null,[open,places]);
 const {date,due}=backupStatus(lastBackupAt);
 const loading=storageMode==='loading';
 const independent=storageMode==='indexeddb';
 const remind=!loading&&!storageError&&hasPhotos&&due;
 const reminder=date?'上次导出已满 30 天，建议重新备份':'尚无导出记录，建议备份照片';

 useEffect(()=>{
  if(open)closeButton.current?.focus();
 },[open]);
 useEffect(()=>{
  if(!open||loading)return;
  let active=true;
  setAvailable(null);
  async function estimate(){
   try{
    const info=await navigator.storage?.estimate?.();
    if(active)setAvailable(availableSiteBytes(info));
   }catch{/* Storage estimates are optional in private browsing and WebViews. */}
  }
  estimate();
  return ()=>{active=false;};
 },[open,loading,places]);

 function close(){
  setOpen(false);
  trigger.current?.focus();
 }
 function handleKey(event){
  if(event.key==='Escape'){event.preventDefault();close();return;}
  if(event.key!=='Tab')return;
  const buttons=event.currentTarget.querySelectorAll('button:enabled');
  const first=buttons[0],last=buttons[buttons.length-1];
  if(event.target===(event.shiftKey?first:last)){
   event.preventDefault();
   (event.shiftKey?last:first).focus();
  }
 }

 return <>
  <button type="button" className="photo-storage-open" ref={trigger} aria-haspopup="dialog"
   aria-label="照片空间" aria-description={remind?reminder:undefined} disabled={loading}
   onClick={()=>setOpen(true)}>
   <Images size={16} aria-hidden="true"/>照片空间
   {remind&&<span className="photo-storage-dot" aria-hidden="true" title={reminder}/>}
  </button>
  {open&&createPortal(<div className="overlay photo-storage-overlay">
   <section className="dialog photo-storage" role="dialog" aria-modal="true" aria-label="照片空间" onKeyDown={handleKey}>
    <div className="photo-storage-heading">
     <h2>照片空间</h2>
     <button type="button" ref={closeButton} onClick={close} aria-label="关闭照片空间"><X size={20}/></button>
    </div>
    <div className="photo-storage-body">
     {storageError&&<p className="warning">{storageError}</p>}
     <div className="photo-storage-total">
      <strong>{formatPhotoBytes(independent?usage.uniqueBytes:usage.bytes)}</strong>
      <span>共 {usage.count} 张 · 营地 {usage.placeCount} 张 · 实测 {usage.visitCount} 张</span>
      {independent&&usage.uniqueCount<usage.count&&<p>各处照片合计 {formatPhotoBytes(usage.bytes)}，相同图片只存一份，实际保存 {usage.uniqueCount} 张。</p>}
      <p>按压缩后的 JPEG 大小统计。{independent?'照片独立保存在本机照片库，不占用营地文字存储额度。':'此设备暂时无法打开独立照片库，照片和地点记录共用浏览器本地容量。'}</p>
      {available!==null&&<p>浏览器估算本站还可用约 {formatPhotoBytes(available)}，与其他数据和缓存共用。</p>}
     </div>
     <div className="photo-storage-backup">
      <div>
       <strong>{storageError?'数据读取异常':remind?'建议备份照片':'完整备份'}</strong>
       <p aria-live="polite">{date?'上次导出 '+date.toLocaleDateString('zh-CN'):'本机暂无导出记录'}</p>
      </div>
      <button className="primary" type="button" disabled={busy||loading} onClick={()=>onBackup()}>
       <Download size={16} aria-hidden="true"/>{storageError?'导出可读数据':'导出完整备份'}
      </button>
     </div>
     <p>换机、卸载或清理前，请把备份文件保存到其他位置并确认能打开。</p>
     {usage.rows.length>0?<div className="photo-storage-places">
      <h3>含照片的地点 · {usage.rows.length} 处</h3>
      <p>打开地点后，选「编辑」移除营地照片。实测照片请在「车友实测」中打开对应记录，选「编辑实测」。点照片右上角的 × 后保存。</p>
      <ul>{usage.rows.map(row=><li key={row.id}>
       <button type="button" aria-label={'打开地点：'+row.name} disabled={busy||loading}
        onClick={()=>{setOpen(false);onOpenPlace(row.id);}}>
        <span><strong>{row.name}</strong><small>营地 {row.placeCount} 张 · 实测 {row.visitCount} 张</small></span>
        <span>{formatPhotoBytes(row.bytes)}</span><ChevronRight size={16} aria-hidden="true"/>
       </button>
      </li>)}</ul>
     </div>:<p className="photo-storage-empty">还没有照片。添加营地或实测照片后，可在这里按地点管理。</p>}
    </div>
   </section>
  </div>,document.body)}
 </>;
}
