# Transcribe one quarter (part i of n) of an audio file with faster-whisper small (int8, CPU). Same method as the Bitcoin Today clip routine.
import sys, json, subprocess, numpy as np
from faster_whisper import WhisperModel
i,n,src,out,prompt=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3],sys.argv[4],sys.argv[5]
dur=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',src]).decode())
seg=dur/n; start=i*seg
a=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-ss',str(start),'-t',str(seg+10),'-i',src,'-f','f32le','-ac','1','-ar','16000','-']),dtype=np.float32)
m=WhisperModel('small',device='cpu',compute_type='int8',cpu_threads=2)
rows=[]
for s in m.transcribe(a,language='en',vad_filter=False,condition_on_previous_text=False,beam_size=1,initial_prompt=prompt)[0]:
    t=s.start+start
    if i<n-1 and t>=start+seg: break   # the next part covers this
    rows.append([round(t,2),s.text.strip()])
json.dump({'dur':dur,'rows':rows},open(out,'w'))
