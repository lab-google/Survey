import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Question,TYPES} from '../src/App.jsx';
import '../src/index.css';
const pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const img='data:image/png;base64,'+pixel;
const opt=[{value:'A',label:'Option A',remaining:100},{value:'B',label:'Option B',remaining:100}];
const configs={scale:{min:1,max:5},radio_grid:{cols:['X','Y']},checkbox_grid:{cols:['X','Y']},linked_matrix:{prompts:[{id:'P',label:'Prompt',type:'short'}]},star_rating:{max:5},allocation:{target:100},heatmap:{imageUrl:img},text_highlight:{text:'A test passage to highlight',textVersion:'1'},maxdiff:{setSize:2,rounds:1},terms:{terms:'Short agreement',version:'1'}};
const uploadFn=async(file,id,type)=>({data:{attachmentId:'fixture-'+id,fileName:id+'.png',mimeType:'image/png',size:60}});
const downloadFn=async()=>({data:{mimeType:'image/png',base64:pixel}});
const deleteFn=async()=>({ok:true});
window.toast=()=>{};
window.testValues={};
function Harness(){
  const [values,setValues]=useState({});
  window.testValues=values;
  return <main className="page">{Object.keys(TYPES).map(type=>{
    const q={id:type,type,title:type,required:false,description:'',options:type==='cascading'?[{value:'header',label:'Region/City'},{value:'r/c',label:'North/Town'}]:opt,config:configs[type]||{},validation:{}};
    return <Question key={type} q={q} value={values[type]} disabled={false} error={null} onChange={value=>setValues(old=>({...old,[type]:value}))} uploadFn={uploadFn} downloadFn={downloadFn} deleteFn={deleteFn} projectId="fixture"/>;
  })}</main>
}
createRoot(document.getElementById('root')).render(<Harness/>);
