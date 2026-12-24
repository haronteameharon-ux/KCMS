# Crop each 3D object, and save a small and a large picture for the website.
import glob, os
from PIL import Image
OUT="/home/claude/kcms/web/img/3d"; os.makedirs(OUT,exist_ok=True); tot=0
for p in sorted(glob.glob("out/*.png")):
    n=os.path.basename(p)[:-4]; im=Image.open(p).convert("RGBA"); a=im.getchannel("A").point(lambda v:255 if v>10 else 0); x0,y0,x1,y1=a.getbbox(); s=int(max(x1-x0,y1-y0)*1.05); cx,cy=(x0+x1)/2,(y0+y1)/2
    sq=Image.new("RGBA",(s,s),(0,0,0,0)); sq.paste(im,(int(s/2-cx),int(s/2-cy)))
    for size,suf in ((256,""),(520,"-l")):
        f=f"{OUT}/{n}{suf}.webp"; (sq if s<=size else sq.resize((size,size),Image.LANCZOS)).save(f,"WEBP",quality=82,alpha_quality=88,method=6); tot+=os.path.getsize(f)
    print(n,s,os.path.getsize(f"{OUT}/{n}.webp")//1024,os.path.getsize(f"{OUT}/{n}-l.webp")//1024,end=" | ")
print("\ntotal KB",tot//1024)
