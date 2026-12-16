# Worker i of n: transcribes 10-minute windows i, i+n, i+2n ... of an audio file with faster-whisper small (int8, CPU),
# the same model/settings as the Bitcoin Today clip routine. Small windows keep memory low; finished windows are kept, so a rerun resumes.
import sys, os, json, subprocess, numpy as np
from faster_whisper import WhisperModel
i,n,src,outdir,prompt=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3],sys.argv[4],sys.argv[5]
W=600
dur=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',src]).decode())
nwin=int(dur//W)+1
m=None
for w in range(i,nwin,n):
    out=f'{outdir}/win{w:04d}.json'
    if os.path.exists(out): continue
    start=w*W
    a=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-ss',str(start),'-t',str(W+8),'-i',src,'-f','f32le','-ac','1','-ar','16000','-']),dtype=np.float32)
    rows=[]
    if len(a)>16000:
        m=m or WhisperModel('small',device='cpu',compute_type='int8',cpu_threads=2)
        for s in m.transcribe(a,language='en',vad_filter=False,condition_on_previous_text=False,beam_size=1,initial_prompt=prompt)[0]:
            if s.start>=W: break
            rows.append([round(s.start+start,2),s.text.strip()])
    json.dump(rows,open(out+'.tmp','w')); os.rename(out+'.tmp',out)
json.dump({'dur':dur,'nwin':nwin},open(f'{outdir}/dur.json','w'))
