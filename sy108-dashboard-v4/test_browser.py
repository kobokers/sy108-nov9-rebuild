"""Mock LuCI APIs, test both real JS modules in Chromium (no modem)."""
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).parent
mock=r'''
window._=s=>s;
window.E=function(tag,attrs,children){let e=document.createElement(tag);for(let [k,v] of Object.entries(attrs||{})){if(k==='click')e.addEventListener('click',v);else if(k==='checked')e.checked=v;else e.setAttribute(k,v)};function add(x){if(Array.isArray(x))x.forEach(add);else if(x instanceof Node)e.append(x);else if(x!=null)e.append(String(x))}add(children);return e};
window.live={cfun:1,state:'pdp_active',mode:'nr_lte',sim:{state:'READY'},physical_sim:{slot:0,slots:[{slot:0,switch_supported:true}]},operator:{plmn:'50218',act:16},registration:{act:16,registered:true},nr_registration:{registered:false},cells:[{serving:true,rat:'lte',band:'B3',arfcn:1475,pci:265,rsrp:-103.42,rsrq:-20.33,sinr:-10,sample_uptime:995}]};
window.sample={now_uptime:1000,phase:'done',message:'OK',sample:{sample_uptime:995,category:12,bitmap:1552,enabled:true,carriers:[{band:'B3',earfcn:1475,pci:265},{band:'B8',earfcn:3675,pci:264}]},lte_measurement:{status:'ok',sample_uptime:998,carriers:[{band:'B3',earfcn:1475,pci:265},{band:'B8',earfcn:3675,pci:264,rsrp:-106,rsrq:-22,sinr:0}]}};
window.calls=[];window.rpc={declare:o=>()=>{calls.push(o.method);return Promise.resolve(o.method==='status'?(o.object==='udx.cellular'?live:sample):{accepted:true})}};
window.baseclass={extend:o=>o};window.view=baseclass;window.poll={add:fn=>{window.tick=fn}};window.ui={addNotification:()=>{}};
window.form={JSONMap:class{section(){return {option(){return {value(){}}}}}render(){return Promise.resolve(E('div',{},'Network control mock'))}}};
window.udx={getStatus:()=>Promise.resolve({cellular:live}),table:(title,rows)=>({node:E('section',{},[title,...rows.map(r=>E('p',{},r[0]))]),update:()=>{}}),watch:()=>E('span',{},'Refreshing')};
'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1100,'height':800});page.set_content('<html><body style="font:16px sans-serif;background:#090909;color:#eee"><main style="max-width:1000px;margin:auto"></main></body></html>')
    page.evaluate(mock)
    for name,var in [('sy108ca','sy108ca'),('overview','overview')]:
        page.evaluate('(arg)=>{window[arg.name]=new Function(arg.source)()}',{'name':var,'source':(base/'payload'/f'{name}.js').read_text()})
    page.evaluate('async()=>document.querySelector("main").append(await overview.render({cellular:live}))')
    page.get_by_text('Cat 12',exact=True).first.wait_for()
    assert page.get_by_role('tabpanel').count()==1
    assert page.get_by_text('U Mobile (50218)',exact=True).is_visible()
    assert page.get_by_text('LTE serving (AcT 16)',exact=True).first.is_visible()
    assert page.get_by_text('SCC candidate',exact=True).first.is_visible()
    page.get_by_role('button',name='Refresh carrier measurements',exact=True).click();page.wait_for_function("calls.includes('refresh')")
    assert page.evaluate("calls.filter(x=>x==='configure').length")==0
    page.get_by_role('tab',name='Network controls').click();assert page.get_by_text('Network control mock').is_visible()
    page.get_by_role('tab',name='Carrier aggregation').click();assert page.get_by_role('button',name='Enable Cat 12 / CA').is_visible()
    assert page.get_by_text('-106 dBm',exact=True).last.is_visible()
    page.get_by_role('tab',name='Advanced details').click();assert page.get_by_text('Configured network mode',exact=True).last.is_visible()
    page.get_by_role('tab',name='Overview').click();assert page.get_by_role('button',name='Refresh carrier measurements',exact=True).is_visible()
    page.locator('.sy108-v4').screenshot(path='/mnt/data/sy108-v4-preview.png');page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    browser.close()
print('Browser smoke test passed: tabs, summary, refresh RPC, CA details, responsive width')
