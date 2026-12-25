import os, base64, json, urllib.request
KEY=os.environ['OPENROUTER_API_KEY']
ref=open('/home/mayconpalmeira/.hermes/cache/documents/native-inputs/b85396d8136002dbf7cc04f3dcbc39889da4f9eb435bc6e2b24f71166a673ebe/img_f0065b6fd234.jpg','rb').read()
b64=base64.b64encode(ref).decode()
payload={
 "model":"google/gemini-3.1-flash-image",
 "modalities":["image","text"],
 "messages":[{"role":"user","content":[
   {"type":"text","text":"Use this image ONLY as style reference. Generate a NEW original character: a dark fantasy hooded archer... full body, facing the camera at 3/4, dynamic stance, centered, on a solid pure chroma-key green background (#00FF00), no shadow on background, bold comic/game sprite style, no text, no border."},
   {"type":"image_url","image_url":{"url":f"data:image/jpeg;base64,{b64}"}}
 ]}]
}
req=urllib.request.Request("https://openrouter.ai/api/v1/chat/completions",data=json.dumps(payload).encode(),headers={"Authorization":f"Bearer {KEY}","Content-Type":"application/json"})
try:
    r=json.load(urllib.request.urlopen(req,timeout=180))
except urllib.error.HTTPError as e:
    print("ERR",e.code,e.read()[:800]); raise SystemExit(1)
print(json.dumps(r)[:800])
msg=r['choices'][0]['message']
print("keys",msg.keys())
for im in msg.get('images',[]):
    print("IMG", str(im)[:120])
