"""Run with nl3dpreview: render pocha/hof, then with det: detect pocha/hof."""
import sys
import os
import tempfile
import shutil
import json
from pathlib import Path
import math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/"web/media"
SOURCE = ROOT.parent/"orchestration/reports/3d모델러/3안_현실형/src/render.py"
def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf8")


def geometry(name, scene, cam):
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector

    def project(x,y):
        u,v,_ = world_to_camera_view(scene, cam, Vector((x,y,0)))
        return [u,1-v]

    rows, points = [], []
    for x in (-2.8,0,2.8):
        for y in (0,-1.5,-3):
            u,v = project(x,y)
            points.append([x,y,u,v])
            rows.extend([[x,y,1,0,0,0,-u*x,-u*y,-u],
                         [0,0,0,x,y,1,-v*x,-v*y,-v]])
    h = np.linalg.svd(rows, full_matrices=False)[2][-1].reshape(3,3)
    h /= h[2,2]
    inv = np.linalg.inv(h)

    def apply(m,p):
        v = m @ [*p,1]
        return v[:2]/v[2]

    errors = [np.linalg.norm(apply(inv,(u,v))-[x,y]) for x,y,u,v in points]
    rt = max(np.linalg.norm(apply(inv,apply(h,(x,y)))-[x,y]) for x,y,_,_ in points)
    print(name, "roundtrip m", rt, "projection m", max(errors), flush=True)
    assert rt < 1e-5 and max(errors) < 1e-5
    return dict(version=1, video=name,
        frame=dict(w=scene.render.resolution_x,h=scene.render.resolution_y,t=.5),
        H_img2ground=inv.tolist(), H_ground2img=h.tolist(),
        scale=dict(method="virtual-3d",reference="가상 3D 골목 실측 좌표",uncertainty_pct=0),
        ground_fit=dict(n_points=9,inlier_ratio=1,rms_cm=100*np.sqrt(np.mean(np.square(errors)))),
        ground_poly=[project(x,y) for x,y in [(-2.45,0),(2.45,0),(2.45,-2.95),(-2.45,-2.95)]],
        zone=dict(polygon_m=[[-2.8,0],[2.8,0],[2.8,-1.5],[-2.8,-1.5]],
                  walk_line_m=[[-2.8,-2.32],[2.8,-2.32]],store_side="far",source="scene-edge",
                  basis="가상 3D 골목 가게 전면 벽(Y=0) 기준 · 허가 깊이 1.5m · 보행 확보선 2.32m(시연용 가정)",
                  assumed_depth_m=1.5,assumed_walk_clear_m=2.0),
        bev_extent_m=[-3.3,-3.1,3.3,.4],quality="good",
        model=dict(name="Blender 4.3 Cycles",license="GPL",url="https://www.blender.org/"),
        notes="가상 고정 카메라 · 기물 접지점은 인식 박스 하단 중앙 추정값")




CLIPS = {"pocha":("sim_pocha_out","sim_pocha_fix"),"hof":("sim_hof_block","sim_hof_fix")}


def encode(scene, files, path):
    import bpy
    scene.sequence_editor_clear()
    seq = scene.sequence_editor_create().sequences
    for i,p in enumerate(files,1):
        seq.new_image(str(i),str(p),1,i).frame_final_duration = 1
    scene.frame_start,scene.frame_end = 1,16
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0
    r = scene.render
    r.use_sequencer = True
    r.fps,r.fps_base = 4,1
    r.image_settings.file_format = "FFMPEG"
    r.ffmpeg.format,r.ffmpeg.codec = "MPEG4","H264"
    r.ffmpeg.constant_rate_factor = "HIGH"
    r.ffmpeg.gopsize = 1
    r.filepath = str(path)
    bpy.ops.render.render(animation=True)


CAM = {1:((-4.3,-6.22,5.7),(0,-1.22,.72),32,.076),
       2:((-2.75,-7.5,4.65),(0,-1.25,1.03),29,.043)}
sys.dont_write_bytecode = True


def flex(name):
    """Printed face and light transmission of a weathered backlit sign."""
    from PIL import ImageFont
    hof = name=="gold"
    tool = name.startswith("shop")
    w,h = (2400,210) if tool else (2400,288 if hof else 300)
    face = Image.new("RGB",(w,h),"#526061" if tool else "#d6ad3e" if hof else "#0c4148")
    d = ImageDraw.Draw(face)
    cream,brown = "#fff3ce","#4e1b10"

    def text(word,rect,font,ink,stroke=0,edge=None,offset=(0,0)):
        """Adjust vertical and horizontal scale separately like cut vinyl lettering."""
        f = ImageFont.truetype("C:/Windows/Fonts/"+font+".TTF",200)
        l,t,r,b = f.getbbox(word)
        pad = 28
        layer = Image.new("RGBA",(r-l+2*pad,b-t+2*pad))
        ImageDraw.Draw(layer).text((pad-l,pad-t),word,font=f,fill=ink,
                                  stroke_width=stroke,stroke_fill=edge or ink)
        x,y,a,c = rect
        px,py = round(pad*(a-x)/(r-l)),round(pad*(c-y)/(b-t))
        layer = layer.resize((a-x+2*px,c-y+2*py),Image.Resampling.LANCZOS)
        face.paste(layer,(x-px+offset[0],y-py+offset[1]),layer)

    def phone(x,y,color):
        d.arc((x,y,x+74,y+50),180,360,fill=color,width=13)
        for k in (0,55):
            d.rounded_rectangle((x+k,y+18,x+k+18,y+30),4,color)
        d.polygon([(x+25,y+19),(x+49,y+19),(x+66,y+53),(x+8,y+53)],fill=color)
        d.ellipse((x+29,y+30,x+45,y+46),fill="#69291e" if hof else "#0b3841")

    if tool:
        d.rectangle((12,10,w-12,h-10),outline="#b9ac88",width=6)
        text("동일공구",(53,39,1090,170),"H2HDRM","#d8cfb9",3)
        text("전동공구  ·  산업용 자재",(1195,64,2333,149),"H2GTRE","#bfad80")
    elif hof:
        d.ellipse((48,31,423,254),brown)
        d.ellipse((38,22,411,245),"#aa241c",cream,7)
        d.ellipse((52,33,397,233),outline="#f5b853",width=3)
        text("을지로",(118,55,324,116),"H2PORM",cream,3)
        text("원조",(107,128,335,207),"H2GSRB","#ffe699",4)
        main = (490,43,1633,224)
        for fill,stroke,offset in [(brown,22,(12,14)),(brown,21,(0,0)),("#fff8e9",14,(0,0)),("#b41e13",3,(0,0))]:
            text("황금생맥",main,"H2GTRE",fill,stroke,None,offset)
        d.rounded_rectangle((1712,28,2368,258),15,"#69291e",cream,5)
        text("노가리 · 먹태",(1773,43,2309,98),"H2HDRM","#ffdf7a",2)
        text("생맥주 500",(1812,111,2272,158),"H2GTRE",cream,2)
        d.line((1740,171,2335,171),fill="#e4a750",width=3)
        phone(1746,186,cream)
        text("02-2274-3910",(1843,188,2321,238),"H2GTRE",cream,2)
    else:
        d.rounded_rectangle((55,29,332,270),24,"#b52e1c",cream,6)
        d.rounded_rectangle((67,41,320,258),18,outline="#ef9b70",width=3)
        text("야장",(100,59,286,136),"H2GSRB",cream,4)
        text("포차",(100,160,286,234),"H2GSRB",cream,4)
        for word,rect,color in [("사당",(402,54,839,227),"#ffd579"),
                                 ("실내포차",(910,48,1766,230),"#fff1ce")]:
            text(word,rect,"H2HDRM","#020c11",19,None,(10,14))
            text(word,rect,"H2HDRM",color,12,"#0a131a")
            text(word,rect,"H2HDRM",color,2)
        d.line((1830,44,1830,251),fill="#c6a969",width=4)
        text("생맥주 · 안주류",(1878,63,2337,131),"H2PORM","#ffdc8d",4)
        phone(1862,175,cream)
        text("02-521-4829",(1954,177,2347,232),"H2GTRE",cream,1)

    # Uneven diffuser, tube hot bands and dirt beneath the aluminium cap.
    r = random.Random(190+int(hof))
    rng = np.random.default_rng(85)
    draw = ImageDraw.Draw(face,"RGBA")
    for _ in range(550):
        x = r.randrange(w)
        y = int(h*r.random()**4*.88)
        draw.line((x,0,x+r.randint(-3,3),y),(65,38,17,r.randint(8,49)),r.randint(1,5))
        draw.line((x,h,x,h-int(y*.26)),(52,35,19,32),r.randint(1,4))
    for x in range(18,w,298):
        draw.line((x,0,x+2,r.randint(20,122)),(101,45,14,69),6)
        draw.ellipse((x-4,3,x+4,11),fill=(32,24,16,200))
    for x in ([357,1802] if not hof else [442,1685]):
        draw.line((x,0,x,h),(24,17,12,111),4)
        draw.line((x+4,0,x+4,h),(255,233,173,78),2)
    y,x = np.ogrid[0:1:h*1j,0:1:w*1j]
    gain = .64+.11*np.sin(x*7+.35)
    if not tool:
        for j,peak in enumerate([.175,.49,.82]):
            gain = gain+(.41+.07*np.cos(14*x+j))*np.exp(-((y-peak)/.125)**2)
    gain = gain*(1-.29*(2*y-1)**8)*(1-.25*(2*x-1)**10-.12*x**3)
    a = np.array(face)*gain[:,:,None]+rng.normal(0,4,(h,w,1))
    a[:,:,2] *= .96-.15*(2*y-1)**6
    return Image.fromarray(a.clip(0,255).astype("uint8"))


def hardware(e,idx):
    box,rod,mat,poster,label,lamp = [e[k] for k in "box rod mat poster label lamp".split()]
    black,metal = e["black"],e["steel"]
    aluminium = mat("858783",.35,.55)
    w,z,h = (5.73,2.95,.74) if idx==1 else (6.64,2.86,.806)
    top = z+h/2
    for sign in (-1,1):
        box(sign*w/2,-.249,z,.048,.055,h+.04,aluminium,.005)
        box(0,-.252,z+sign*h/2,w,.066,.035,aluminium,.004)
        box(0,-.288,z+sign*(h/2-.016),w,.009,.009,metal)
    box(0,-.208,top+.042,w+.12,.39,.028,metal,.005).rotation_euler.x=.06
    top += .17 if idx==1 else .13
    for x in [-w*.36,0,w*.36]:
        rod((x,-.185,z+h/2+.04),(x,-.185,top+.08),.024,black)
        box(x,-.185,top+.073,.116,.145,.053,black,.005)
        rod((x,-.19,top+.08),(x,-.72,top+.156),.019,black)
        rod((x,-.718,top+.148),(x,-.73,top+.055),.017,metal)
        box(x,-.74,top+.05,.236,.085,.15,black,.012).rotation_euler.x=-.64
        box(x,-.697,top+.018,.208,.014,.111,e["strip"],.005).rotation_euler.x=-.64
        lamp(x,-.691,top-.026,4,"ffeed5",.26,(x,-.22,z))
        for k in range(6):
            box(x-.093+.037*k,-.786,top+.084,.009,.027,.092,black).rotation_euler.x=-.64
    # Projecting double-sided light box facing down the alley.
    x = -2.93 if idx==1 else 3.49
    zz = 2.13 if idx==1 else 2.04
    for dz in (-.37,.37):
        rod((x,-.1,zz+dz),(x,-.68,zz+dz),.026,black)
    box(x,-.951,zz,.168,.57,1.12,metal,.014)
    color = "942619" if idx==1 else "8c2017"
    blade = label("blade",352,728,color,[(176,177,250,"포" if idx==1 else "호","fff1ca"),
                        (176,537,250,"차" if idx==1 else "프","ffdd89")],1.48)
    for side in (-1,1):
        poster(x+side*.086,-.951,zz,.53,1.066,blade).rotation_euler.z=side*math.pi/2
    box(x,-1.24,zz,.138,.012,1.07,mat(color,.4,0,.76))

def weather(im,name):
    if name in ("board0","gold") or name.startswith("shop"):
        return flex(name)
    w,h = im.size
    rng = np.random.default_rng(w)
    yy,xx = np.ogrid[-1:1:h*1j,-1:1:w*1j]
    gain = 1-.21*(xx**6+yy**6)-rng.exponential(.032,w)[None,:]*(1-yy)/2
    a = np.array(im)*gain[:,:,None]+rng.normal(0,6,(h,w,1))
    a = Image.fromarray(a.clip(0,255).astype("uint8"))
    d = ImageDraw.Draw(a,"RGBA")
    for i in range(1,6):
        d.rectangle((i,i,w-i,h-i),outline=(43,34,22,90))
    for _ in range(w//6):
        x = int(rng.integers(w))
        d.line((x,0,x,int(h*rng.random()**3)),(73,42,16,25),width=2)
    for j in range(w//16):
        x = int(rng.integers(0,w))
        y = int(rng.integers(h-9,h))
        d.line((x,y,x+int(rng.integers(2,19)),y-1),(81,53,31,90),2)
    return a


def maps(kind,wet):
    rng = np.random.default_rng(927)
    r = random.Random(301)
    n = 1024
    yy,xx = np.mgrid[:n,:n]/n
    grain = rng.normal(0,1,(n,n))
    if kind=="road":
        base = np.array([32,34,37])
        value = 1+grain*.41
    elif kind=="tile":
        base = np.array([98,96,94])
        value = 1+grain*.17
    elif kind=="wood":
        base = np.array([119,82,55])
        value = 1+.16*grain+.13*np.sin(900*xx+3*np.sin(10*yy))-.27*(xx*28%1<.04)
    else:
        base = np.array([111,116,123])
        value = .97-.49*yy**4+.15*grain+.08*np.sin(yy*math.pi*112)
    im = Image.fromarray(np.clip(value[:,:,None]*base,0,255).astype("uint8"))
    d = ImageDraw.Draw(im,"RGBA")
    puddle = Image.new("L",(n,n))
    dp = ImageDraw.Draw(puddle)
    if kind in ("road","tile"):
        for j in range(32 if wet else 17):
            x,y = r.randrange(n),r.randrange(n)
            for k in range(25):
                x+=r.randrange(-20,21)
                y+=r.randrange(-11,12)
                a,b = r.randrange(6,53),r.randrange(4,26)
                dp.ellipse((x-a,y-b,x+a,y+b),255)
        for j in range(48):
            x,y = r.randrange(n),r.randrange(n)
            pts = [(x,y)]
            dx,dy = r.uniform(-9,9),r.uniform(-8,8)
            for k in range(r.randint(7,44)):
                x+=dx+r.uniform(-7,7)
                y+=dy+r.uniform(-6,6)
                pts.append((x,y))
            d.line(pts,(10,10,11,155),width=4 if j%12==0 else 1)
        for i in range(22000):
            x,y = r.randrange(n),r.randrange(n)
            d.line((x,y,x+r.randrange(3),y+1),r.choice([(201,198,175,64),(9,10,12,114)]))
    if kind=="shutter":
        for i in range(1700):
            x,y = r.randrange(n),r.randrange(n)
            d.line((x,y,x+r.randint(-1,1),y+r.random()**4*92),(116,47,12,189),r.randint(1,4))
        for i in range(80):
            x = r.randrange(n)
            d.line((x,0,x,n),(47,32,19,32),r.randint(1,6))
    mask = np.asarray(puddle.filter(ImageFilter.GaussianBlur(2.2)))/255
    # Eroded drainage paths. Vary local wetness continuously between gravel ridges.
    if kind in ("road","tile"):
        field = np.zeros((n,n))
        for w,h,amp in [(9,15,.22),(22,64,.29),(52,145,.23),(171,312,.14)]:
            patch = Image.fromarray(rng.normal(size=(h,w)).astype("float32"))
            field += amp*np.asarray(patch.resize((n,n),Image.Resampling.BICUBIC))
        mask = field+.35*mask+(.38 if wet else -.04)
    gloss = np.clip((mask-.2+grain*.102)*1.48,0,1)
    rough = .865-.752*gloss+.023*grain
    a = np.asarray(im)*(1-.24*gloss[:,:,None])
    Image.fromarray(a.astype("uint8")).save(kind+".png")
    Image.fromarray((rough.clip(.06,.92)*255).astype("uint8")).save(kind+"_r.png")


def wrap(e,m,kind,scale):
    import bpy
    n = m.node_tree.nodes
    link = m.node_tree.links.new
    p = n.get("Principled BSDF").inputs
    pos = n.new("ShaderNodeNewGeometry").outputs["Position"]
    transform = n.new("ShaderNodeVectorMath")
    transform.operation = "SCALE"
    transform.inputs["Scale"].default_value = scale
    link(pos,transform.inputs[0])
    if kind in ("wood","shutter"):
        separate = n.new("ShaderNodeSeparateXYZ")
        combine = n.new("ShaderNodeCombineXYZ")
        link(transform.outputs[0],separate.inputs[0])
        link(separate.outputs[0],combine.inputs[0])
        link(separate.outputs[2],combine.inputs[1])
        transform = combine
    for suffix,key in [("","Base Color"),("_r","Roughness")]:
        t = n.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.abspath(kind+suffix+".png"),check_existing=True)
        if suffix:
            t.image.colorspace_settings.name = "Non-Color"
        link(transform.outputs[0],t.inputs[0])
        link(t.outputs[0],p[key])
        if not suffix and kind in ("tile","road"):
            bump = n.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = .43
            bump.inputs["Distance"].default_value = .0045
            link(t.outputs[0],bump.inputs["Height"])
            link(bump.outputs[0],p["Normal"])


def optics(im,frame=0):
    light = im.convert("L").point([max(0,i-210)*5 for i in range(256)])
    bloom = Image.blend(light.filter(ImageFilter.GaussianBlur(6)),
                        light.filter(ImageFilter.GaussianBlur(18)),.48)
    im = im.filter(ImageFilter.GaussianBlur(.45)).filter(ImageFilter.UnsharpMask(1,45,2))
    h,w = im.height,im.width
    y,x = np.ogrid[-1:1:h*1j,-1:1:w*1j]
    vig = (1-.081*(x*x+y*y)).astype(np.float32)
    a = np.asarray(im,dtype=np.float32)
    lum = a[:,:,1]/255
    rng = np.random.default_rng(32+frame)
    noise = rng.standard_normal((h,w),dtype=np.float32)*(4.3-2.9*lum)
    glow = np.asarray(bloom,dtype=np.float32)*.22
    for k,(lo,hi) in enumerate([(0,7),(4,2),(9,-4)]):
        v = a[:,:,k]
        v += lo+(hi-lo)*lum+glow+10*lum*(1-lum)*(lum-.5)
        v *= vig
        v += noise+rng.standard_normal((h,w),dtype=np.float32)*1.45
    return Image.fromarray(a.clip(0,255).astype("uint8"))
def moulded_chairs(e,armed):
    """Subdivision control cages in metres. Local +Y points toward the back."""
    import bpy
    verts,faces = [],[]
    def point(x,y,z):
        verts.append((x,y,z))
        return len(verts)-1

    def join(a,b,closed=False):
        for i in range(len(a) if closed else len(a)-1):
            j = (i+1)%len(a)
            faces.append((a[i],a[j],b[j],b[i]))

    # Four flared corner sections blend into a continuous apron and rolled seat lip.
    rings = [[] for _ in range(8)]
    for side in range(4):
        c,s = math.cos(side*math.pi/2),math.sin(side*math.pi/2)
        for u,foot,spread in [(-.209,.003,.049),(-.185,.003,.049),(-.158,.003,.049),
                              (-.156,.292,.015),(-.123,.365,0),(0,.374,0),
                              (.123,.365,0),(.156,.292,.015),(.158,.003,.049),(.185,.003,.049)]:
            for row,(z,w,f) in enumerate([(foot,.207,1),(foot+.012,.207,.96),
                    (foot+.55*(.388-foot),.209,.41),(.389,.212,.04),(.422,.211,0),
                    (.437,.198,0),(.438,.174,0),(.421,.105,0)]):
                x = u*w/.209+math.copysign(spread*f,u)
                y = -w-spread*f
                rings[row].append(point(c*x-s*y,s*x+c*y,z))
    for a,b in zip(rings,rings[1:]):
        join(a,b,True)
    faces.append(tuple(rings[-1]))

    # A curved sheet runs from the back around both arms. The inner edge of
    # each cutout is defined independently of the outer shoulder silhouette.
    if armed:
        profile = [
            (.081,.199,.704,.836),(.109,.193,.701,.828),(.153,.170,.694,.805),
            (.199,.123,.674,.78),(.223,.051,.645,.737),(.229,-.044,.628,.707),
            (.223,-.124,.611,.692),(.213,-.151,.571,.679),(.206,-.161,.516,.657),
            (.201,-.164,.427,.612),(.196,-.193,.422,.542),(.194,-.199,.419,.425)]
    else:
        profile = [
            (.044,.197,.628,.838),(.049,.197,.688,.837),(.067,.196,.724,.836),
            (.11,.192,.735,.833),(.15,.184,.718,.823),(.178,.174,.697,.808),
            (.179,.166,.63,.791),(.182,.163,.53,.748),(.18,.166,.426,.624),
            (.211,.173,.424,.51),(.209,.174,.42,.425)]
    half = [.008,.026,.037,.048,.055,.063,.077,.092] if armed else [.016,.032,.044]
    xs = [-x for x in reversed(half)]+half
    zs = [.415,.439,.45,.466,.49,.61,.645,.659,.686,.739,.765,.78,.811,.828,.844]
    grid = []
    for z in zs:
        row = []
        for x in xs:
            shape = (x/half[-1])**2
            row.append(point(x,.19+.096*(z-.42)-shape*.009,z-.007*shape))
        grid.append(row)
    # Open handle and drainage vents with rounded ends after subdivision.
    for j in range(len(zs)-1):
        for i in range(len(xs)-1):
            x = abs((xs[i]+xs[i+1])/2)
            if j==11 and x<.054:
                continue
            if armed and 3<=j<6 and (x<.0061 or .036<x<.038):
                continue
            faces.append((grid[j][i],grid[j][i+1],grid[j+1][i+1],grid[j+1][i]))
    for sign in (-1,1):
        edge = -1 if sign>0 else 0
        # Continue the outer columns of the centre panel into each wing.
        start = 9 if not armed else 8
        prev = [row[edge] for row in grid[start:]]
        for x,y,low,high in profile[1:]:
            col = []
            for j in range(len(prev)):
                t = j/(len(prev)-1)
                z = low+(high-low)*t
                lean = max(0,z-.42)*(.105 if not armed else .132*max(0,y/.2))
                col.append(point(sign*(x+.008*math.sin(t*math.pi)),y+lean,z))
            join(prev,col) if sign<0 else join(col,prev)
            prev = col

    mesh = bpy.data.meshes.new("PP armchair" if armed else "PP side chair")
    mesh.from_pydata(verts,[],faces)
    mesh.validate()
    mesh.update()
    template = e["obj"](mesh,(0,0,0))
    smooth = template.modifiers.new("Mould curves","SUBSURF")
    smooth.levels = smooth.render_levels = 2
    wall = template.modifiers.new("Injection wall","SOLIDIFY")
    wall.thickness = .018 if armed else .013
    wall.offset = 0
    radius = template.modifiers.new("Rolled edges","BEVEL")
    radius.width = .004
    radius.segments = 3
    radius.limit_method = "ANGLE"
    radius.angle_limit = .9
    bpy.context.view_layer.update()
    evaluated = template.evaluated_get(bpy.context.evaluated_depsgraph_get())
    master = bpy.data.meshes.new_from_object(evaluated)
    bpy.data.objects.remove(template,do_unlink=True)
    for f in master.polygons:
        f.use_smooth = True
    models = {}
    for key,color in ({"G":"266847","S":"63666a"} if armed else
                      {"R":"c5201c","B":"183ea1","S":"696e72"}).items():
        mat = e["mat"](color,.20 if armed else .215)
        shader = mat.node_tree.nodes["Principled BSDF"].inputs
        shader["Coat Weight"].default_value = .35
        shader["Coat Roughness"].default_value = .17
        models[key] = master.copy()
        models[key].materials.append(mat)

    def chair(x,y,a,m,idx=0):
        if armed:
            key = "S" if x< -1.8 or -.95<x<-.8 or .6<x<.8 else "G"
        else:
            key = {1:"B",3:"R",4:"S",5:"B",7:"R"}.get(idx,"BSRR"[int(abs(10*x))%4])
        return e["obj"](models[key],(x,y,0),(0,0,a))
    return chair

def hof(e,source):
    from mathutils import Vector
    exec(source.split("box(0,0,-.12")[0]+"items=[]\n"+source[source.index("def chair("):source.index("def table(")],e)
    e["chair"] = moulded_chairs(e,True)
    box,rod,cyl,ball,lamp,mat,poster,label,chair = [e[k] for k in
        "box rod cyl ball lamp mat poster label chair".split()]
    steel,dark,black,wood,glass,bulb,white,strip = [e[k] for k in
        "steel dark black wood glass bulb white strip".split()]
    shutter = mat("58565a",.55,.25)
    wrap(e,shutter,"shutter",.34)
    red,green,yellow = mat("ae3930",.38),mat("2c784c",.41),mat("e9bc48",.34)
    box(0,0,-.1,40,35,.2,e["road"])
    for x in range(-11,12):
        box(x,-3,.002,.994,.083,.003,e["paint"])
        for _ in range(16):
            box(x+e["r"]()-.5,-3+e["r"]()*.08-.04,.004,.04,.012,.002,e["road"])
    for x in (-2.2,2.1):
        box(x,-2.75,.005,.63,.26,.009,mat('545455',.46,.58))
        for i in range(16):
            box(x-.276+i*.036,-2.75,.011,.021,.227,.004,black)
    for sign in (-1,1):
        x = sign*6.35
        box(x,.11,2,6,.2,4,dark)
        for i in range(55):
            box(x,-.01,i*.052,5.9,.052,.048,shutter,.005)
        box(x,-.08,2.95,6,.24,.47,dark)
        poster(x,-.209,2.95,5.88,.46,label("shop"+str(sign),1700,142,"414649",
               [(850,70,83,"동 일 공 구    ·    전 기 자 재","dedcce")],.45))
        box(sign*3.36,0,1.9,.15,.32,3.8,e["pale"])
    box(0,3.18,1.9,6.7,.2,4,e["wall"])
    box(0,.1,3.8,6.7,.2,2,dark)
    box(0,1.22,.47,3.7,.6,.94,wood)
    box(0,1.22,.98,3.8,.69,.08,steel)
    for i in range(4):
        x = -1.1+i*.41
        cyl(x,1.14,1.26,.056,.52,steel)
        rod((x,1.14,1.41),(x,.91,1.41),.024,steel)
        cyl(x,.91,1.5,.027,.19,black)
        ball(x,.91,1.61,.039,yellow)
        cyl(x+.14,.99,1.15,.072,.26,glass)
    for j in (-1,0,1):
        x = j*2.2
        box(x,0,1.1,2.16,.03,2.2,glass)
        for dx in (-1.08,0,1.08):
            box(x+dx,-.045,1.12,.043,.08,2.24,dark)
        for z in (.06,.87,2.18):
            box(x,-.049,z,2.2,.08,.055,steel)
        cyl(x+.1,-.13,1,.021,.52,steel)
        lamp(x,1.94,2.14,164,"ffad65",.62,(x,1,.65))
        rod((x-.94,-.47,2.08),(x+.94,-.47,2.08),.033,strip)
        lamp(x,-.58,2.02,43,"fff3e5",.85,(x,-1.4,.1))
    for i in range(36):
        x = (i-17.5)*.184
        m = red if i%2 else white
        box(x,-.28,2.34,.184,.59,.03,m).rotation_euler.x=.28
        box(x,-.56,2.18,.184,.026,.17,m)
    box(0,-.1,2.86,6.65,.24,.81,yellow)
    board = label("gold",2000,240,"e9bc48",[(352,120,80,"을지로 · 노가리","99251A"),
                 (1230,112,185,"황 금 생 맥","BD261F"),(1850,117,58,"生 500","BD261F")],1.26)
    poster(0,-.225,2.86,6.59,.78,board)
    for z in (2.45,3.28):
        box(0,-.23,z,6.7,.05,.045,dark)
    for i in range(-8,9):
        x = .8*i-.19
        z = 3.0+.012*x*x
        rod((x,-2.12,z),(x+.8,-2.12,3.0+.012*(x+.8)**2),.013,black)
        cyl(x,-2.12,z-.08,.021,.16,black)
        ball(x,-2.12,z-.19,.054,bulb)
        if i%2==0:
            lamp(x,-2.12,z-.23,9,"ffb56a",.14)
    for x in (-2.87,2.89):
        for i in range(3):
            z = .16+i*.32
            box(x,-.32,z,.51,.39,.31,yellow,.014)
            for dz in (-.12,.12):
                box(x,-.32,z+dz,.53,.41,.021,red)
            box(x,-.52,z+.062,.16,.015,.049,black,.006)
            for j in range(6):
                box(x-.21+.084*j,-.521,z-.051,.048,.015,.067,dark)
        for j in range(4):
            cyl(x-.18+.12*j,-.38,1.03,.035,.15,e["green"])
    cyl(3.96,-1.16,.06,.21,.12,black)
    cyl(3.96,-1.16,1.11,.025,2.19,steel)
    for i in range(8):
        import math
        cyl(3.96+.063*math.sin(i*.785),-1.16+.063*math.cos(i*.785),1.55,
            .089,1.23,red if i%2 else white,12,.014)
    cyl(3.96,-1.16,1.34,.143,.052,dark)
    box(-3.29,-1.2,.54,.57,.1,1.08,wood,.015)
    poster(-3.29,-1.26,.54,.52,.96,label("menu",400,740,"232522",
           [(200,132,94,"노가리","fff2af"),(200,310,93,"3,000","ffffff"),
            (200,488,88,"생맥주","fff2af"),(200,629,86,"4,500","ffffff")],.31))
    amber = mat("bf7723",.19,.14)
    for x in (-1.43,0,1.43):
        y = -2.36 if x==0 else (-.81 if x<0 else -.89)
        if x==0:
            before = set(e["s"].objects)
        box(x,y,.71,.78,.69,.077,red,.024)
        for side in (-1,1):
            for k in (-1,1):
                rod((x+side*.31,y+k*.26,.015),(x+side*.28,y-k*.24,.68),.023,dark)
            if x<0 and side==1:
                continue
            u,v=x+side*.235,y+side*x*.081
            cyl(u,v,.85,.056,.2,amber)
            cyl(u,v,.76,.063,.016,glass)
            for dz in (.82,.91):
                rod((u,v,dz),(u+.089,v,dz),.009,glass)
            cyl(u+.089,v,.865,.01,.09,glass)
            cyl(u,v,.955,.057,.019,white)
        cyl(x,y,.767,.14,.035,white)
        for k in range(5):
            box(x,y+.038*(k-2),.798,.208,.034,.024,wood,.008,.11*k)
        left = chair(x-.715,-.355 if x>0 else y+.04,(2.57 if x==0 else 1.48+.12*x),green)
        right = chair(x+.715,-.36 if x<0 else y-.033,(-.63 if x>0 else (-.97 if x<0 else -1.39)),green)
        bottle(e,x+.09,y+.19)
        if x>0:
            bottle(e,x-.07,y+.204)
            box(x-.255,y-.166,.82,.123,.115,.15,wood,.005)
            box(x-.255,y-.166,.918,.084,.009,.057,white,.004)
        if x<0:
            cyl(x+.228,y+.079,.787,.082,.073,steel)
            cyl(x+.228,y+.079,.826,.073,.007,wood)
        cyl(x-.17,y-.19,.805,.04,.105,steel)
        box(x+.1,y-.16,.768,.22,.009,.013,steel,.003,.12+x*.04)
        box(x+.1,y-.18,.768,.22,.009,.013,steel,.003,.12+x*.04)
        if x==0:
            rig = e["obj"](None,(0,y,0))
            for ob in set(e["s"].objects)-before-{left,right,rig}:
                ob.parent = rig
                ob.location.y -= y
            e["middle"],e["pair"] = rig,(left,right)
    scene = e["s"]
    cam = e["obj"](e["D"].cameras.new("hof"),CAM[2][0])
    scene.camera = cam
    cam.rotation_euler = (Vector(CAM[2][1])-cam.location).to_track_quat("-Z","Y").to_euler()
    cam.data.lens = CAM[2][2]
    e["cam"] = cam
    e["sky"][1].default_value = .21
    scene.view_settings.exposure = -.48
    lamp(-4,-4,4.7,580,"c7ddff",.36,(0,-1,0))
    details(e)

def bottle(e,x,y,z=.751):
    cyl = e["cyl"]
    cyl(x,y,z+.094,.038,.188,e["green"],20)
    cyl(x,y,z+.201,.038,.03,e["green"],20,.016)
    cyl(x,y,z+.255,.016,.079,e["green"])
    cyl(x,y,z+.106,.039,.075,e["white"])


def details(e):
    box,cyl,rod,ball,mat,poster,label,lamp = [e[k] for k in
        "box cyl rod ball mat poster label lamp".split()]
    black,steel,dark,wood,white = [e[k] for k in "black steel dark wood white".split()]
    for z in (.81,1.28,1.73):
        box(0,2.74,z,6.6,.36,.056,steel)
        for k in range(25):
            x = -3.1+k*.25
            if k%3==1:
                bottle(e,x,2.68,z+.03)
            else:
                cyl(x,2.73,z+.13,.091,.19,random.choice([wood,steel,dark]))
    for x in (-2.45,2.45):
        cyl(x,1.02,.73,.49,.065,wood)
        for side in (-1,1):
            cyl(x+.34*side,1.14,.6,.2,1.17,dark)
            ball(x+.34*side,1.14,1.32,.136,black)
        bottle(e,x,.72)
        lamp(x,.73,1.81,46,"ff9f52",.18)
        cyl(x,.73,1.98,.23,.19,dark,32,.085)
        ball(x,.73,1.86,.065,e["bulb"])
    for side in (-1,1):
        x = side*3.42
        for dx in (0,.073,.134):
            cyl(x+dx,-.17,1.85,.027,3.7,steel)
        for z in (.4,1.14,1.95,2.6):
            box(x+.07,-.19,z,.24,.084,.032,dark)
        box(x,-.23,1.44,.27,.155,.43,e["pale"],.01)
        box(x,-.319,1.52,.18,.022,.084,black)
        for k in range(3):
            rod((x,-.36,2.38+k*.08),(x+side*5,-.41,2.02+k*.09),.013,black)
        lamp(x,-1.4,2.5,64,"aac7ff",.3,(x+side,0,1.4))
        box(x+side*.85,-.19,.39,1,.36,.76,e["pale"],.018)
        for j in range(26):
            box(x+side*.85,-.38,.13+j*.019,.82,.03,.012,dark)
    menu = label("offer",350,550,"d4c594",[(175,90,58,"오늘의 안주","612519"),
          (175,222,76,"먹태구이","221916"),(175,369,66,"노가리","32211a"),(175,475,55,"생맥주","852416")],.22)
    for x in (-2.76,1.63):
        poster(x,-.071,1.41,.43,.69,menu)
    # Sun-bleached notices, drain collars, utility service stickers.
    fine = label("warning",440,220,"dedaa4",[(220,54,54,"주 차 금 지","a02a1e"),
                 (220,146,36,"화 물 차 전 용","141b21")],.17)
    poster(-3.97,-.054,1.82,.48,.24,fine)
    poster(3.98,-.054,1.47,.48,.24,fine)
    for x in (-3.42,3.42):
        poster(x,-.323,1.35,.21,.096,fine)
        for h in (.52,.57,2.36):
            cyl(x,-.17,h,.046,.046,dark)
    # Insulated compressor piping, rain marks and layered adhesive notices.
    for side in (-1,1):
        x = side*3.73
        for i in range(2):
            cyl(x+side*.064*i,-.107,1.58,.025,3.12,e["pale"])
        for z in (1.1,1.78,2.38):
            box(x,-.115,z,.23,.086,.042,steel)
        for j in range(3):
            box(x+side*(.31+.077*j),-.046,1.12+.14*j,.17,.013,.21,
                [e["pale"],wood,white][j],.003)
    for j in range(145):
        box(random.uniform(-5,5),random.uniform(-4,-.2),.005,random.uniform(.012,.072),
            .018,.002,random.choice([wood,black,e["pale"]]),0,random.random()*4)


def pocha(e,source):
    model,loop = source.split("for arg in sys.argv[1:]:")
    setup,layout = model.rsplit("for j in [-1,0,1]:",1)
    exec(setup,e)
    chair,table = moulded_chairs(e,False),e["table"]
    places = {1:(-2,-.85),2:(-1.26,-.85),3:(-1.01,-1.88),4:(-.51,-.46),
              5:(.42,-.45),6:(1.17,-.87),7:(1.84,-1.26)}
    e["moving"] = {}
    def place(x,y,a,m,n):
        if n!=8:
            e["moving"][n] = chair(*places.get(n,(x,y)),math.pi+math.radians(28) if n==3 else {1:2.37,4:-.83,5:1.73,7:-1.29}.get(n,a),m,n)
    e.update(chair=place,table=lambda x,y,n:table(*places.get(n,(x,y)),n))
    exec("for j in [-1,0,1]:"+layout,e)
    exec("for arg in [2]:"+loop.split(" def proj(")[0],e)
    e["cam"].data.shift_y = CAM[1][3]
    for ob in e["s"].objects:
        if ob.type=="LIGHT" and ob.data.energy==255:
            ob.data.size=.42
            ob.data.energy=420

    # Fan, motor and weatherproof service conduit on the outdoor condenser.
    box,rod,cyl,mat = e["box"],e["rod"],e["cyl"],e["mat"]
    pale,steel,dark,black = e["pale"],e["steel"],e["dark"],e["black"]
    u = 2.287
    rod((u,-.591,.397),(u,-.602,.397),.278,pale,N=48)
    rod((u,-.603,.397),(u,-.612,.397),.251,black,N=48)
    for j in range(5):
        t = math.tau*j/5
        blade = box(u+.144*math.sin(t),-.619,.397+.144*math.cos(t),.082,.012,.19,dark,.005)
        blade.rotation_euler.y = t+.43
    rod((u,-.63,.397),(u,-.645,.397),.055,pale)
    for j in range(-9,10):
        w = math.sqrt(.248**2-(j*.026)**2)
        box(u,-.65,.397+j*.026,2*w,.013,.009,steel)
    for j in (-1,1):
        box(2.4+j*.31,-.346,.778,.046,.415,.027,dark)
        cyl(2.835+j*.029,-.136,1.88,.024,3.76,pale)
    for z in (.95,1.43,1.98):
        box(2.834,-.16,z,.16,.078,.039,steel)
    sticker = e["label"]("repair",270,172,"ddddcc",[(135,47,44,"? ? ?","3b4581"),(135,123,34,"?? ??","252521")])
    e["poster"](2.683,-.599,.532,.165,.105,sticker)
    for m in e["tile"]:
        wrap(e,m,"tile",.214)


def render(idx,tmp):
    import bpy
    os.chdir(tmp)
    random.seed(711)
    for kind in ["road","wood",("tile" if idx==1 else "shutter")]:
        maps(kind,idx==1)
    src = SOURCE.read_text(encoding="utf8").replace("s.render.threads=6","s.render.threads=4")
    src = src.replace(" im.save(name+", " im=weather(im,name)\n im.save(name+")
    src = src.replace("malgunbd.ttf","H2HDRM.TTF").replace("1.6)"+chr(10)+" box(x,2,1.4","1.38)"+chr(10)+" box(x,2,1.4")
    src = src.replace("be1f14","ac342b").replace("134784","31537d").replace("if noise:","if noise>9:")
    src = src.replace("(.49,1,1.49)","(.18,.49,1.77)")
    e = {"__file__":str(tmp/"preview.py"),"weather":weather}
    (pocha if idx==1 else hof)(e,src)
    hardware(e,idx)
    e["cam"].data.shift_y = CAM[idx][3]
    wrap(e,e["road"],"road",.162)
    wrap(e,e["wood"],"wood",.55)
    e["sky"][0].default_value = e["rgb"]("1a2844")
    e["sky"][1].default_value = .024
    s = e["s"]
    if idx==2:
        # Glass coating and interior contrast
        e["glass"].node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value=.22
        for ob in s.objects:
            if ob.type=="LIGHT" and ob.data.energy==164:
                ob.data.energy=225
    s.view_settings.look="AgX - Medium High Contrast"
    s.view_settings.exposure=-.63 if idx==1 else -.81
    s.render.resolution_x,s.render.resolution_y=960,552
    s.render.threads=4
    s.cycles.samples=12
    s.cycles.max_bounces=4
    s.cycles.use_denoising=True
    animate(e,idx,tmp)



def smooth(t):
    t = max(0.,min(1.,t))
    return t*t*(3-2*t)


def pose(e,idx,f):
    # World-space transforms at the approved endpoint. The right chair
    # starts later, while the centre table carries its food and glassware.
    if idx==1:
        t = smooth((f-3)/8)
        r = smooth((f-6)/5)
        chair = e["moving"][3]
        chair.location.xy = (-.06-.95*t,-1.045-.835*t)
        chair.rotation_euler.z = math.pi+math.radians(28)*t
        other = e["moving"][7]
        other.location.xy = (1.91-.07*r,-.98-.28*r)
        other.rotation_euler.z = -1.49+.2*r
    else:
        t = smooth((f-3.42)/7.3)
        left = smooth((f-3)/7.22)
        right = smooth((f-3.84)/7.16)
        table = e["middle"]
        table.location.xy = (.035*(1-t),-.86-1.50*t)
        table.rotation_euler.z = .085*(1-t)
        a,b = e["pair"]
        a.location.xy = (-.715,-1.035-1.285*left)
        a.rotation_euler.z = math.pi/2+(2.57-math.pi/2)*smooth((f-5)/5.3)
        b.location.xy = (.716-.001*right,-1.015-1.378*right)
        b.rotation_euler.z = -1.68+.29*right


def animate(e,idx,tmp):
    import bpy
    scene,cam = e["s"],e["cam"]
    store = "pocha" if idx==1 else "hof"
    bpy.context.view_layer.update()
    geo = geometry(CLIPS[store][0],scene,cam)
    scene.render.use_persistent_data = True
    stills = {}
    for f in (3,11,4,5,6,7,8,9,10):
        pose(e,idx,f)
        scene.render.filepath = str(tmp/f"pose{f}.png")
        bpy.ops.render.render(write_still=True)
        stills[f] = Image.open(scene.render.filepath).convert("RGB")
    sequence = []
    for f in range(16):
        p = tmp/f"isp{f}.png"
        optics(stills[max(3,min(11,f))],f).save(p,compress_level=2)
        sequence.append(p)
    scene.view_settings.look = "None"
    for name in CLIPS[store]:
        path = tmp/(name+".mp4")
        encode(scene,sequence,path)
        shutil.copyfile(path,OUT/path.name)
        save(OUT/(name+".geo.json"),dict(geo,video=name))
        sequence.reverse()


def main():
    action,store = sys.argv[1:]
    if action=="render":
        cwd = Path.cwd()
        with tempfile.TemporaryDirectory() as tmp:
            try:
                render({"pocha":1,"hof":2}[store],Path(tmp))
            finally:
                os.chdir(cwd)
    elif action=="detect":
        detect(store)
    else:
        raise ValueError(action)


def decode(name):
    import cv2
    cap = cv2.VideoCapture(str(OUT/(name+".mp4")))
    try:
        assert cap.get(cv2.CAP_PROP_FPS)==4
        for prop,allowed in [(cv2.CAP_PROP_FOURCC,("avc1","h264")),
                             (cv2.CAP_PROP_CODEC_PIXEL_FORMAT,("I420",))]:
            assert int(cap.get(prop)).to_bytes(4,"little").decode() in allowed
        for i in range(16):
            ok,im = cap.read()
            assert ok and im.shape==(552,960,3)
            yield im
        assert not cap.read()[0]
    finally:
        cap.release()


def track(frames,run):
    last = {}
    counts = {"chair":0,"table":0}
    def center(b):
        return ((b[0]+b[2])/2,(b[1]+b[3])/2)
    for i,frame in enumerate(frames):
        candidates = []
        for j,o in enumerate(frame):
            for key,(idx,p) in last.items():
                if p["c"]!=o["c"] or i-idx>4:
                    continue
                d = math.dist(center(p["b"]),center(o["b"]))
                if d<=.12:
                    candidates.append((run.iou(p["b"],o["b"])-d/.12,j,key))
        used = set()
        for score,j,key in sorted(candidates,reverse=True):
            if key not in used and "id" not in frame[j]:
                frame[j]["id"] = key
                used.add(key)
        for o in frame:
            c = o["c"]
            if "id" not in o:
                counts[c]+=1
                o["id"] = c[0].upper()+str(counts[c])
            last[o["id"]] = (i,o)
        frame.sort(key=lambda o:o["id"])


def export(store,frames,run):
    import check_det
    keys = sorted({o["id"] for f in frames for o in f})
    for name in CLIPS[store]:
        regs = []
        for key in keys:
            hits = [(i,o) for i,f in enumerate(frames) for o in f if o["id"]==key]
            if len(hits)<2:
                continue
            foot = run.center(o["foot"] for i,o in hits)
            box = run.center(o["b"] for i,o in hits)
            regs.append(dict(id=key,c=hits[0][1]["c"],b=box,foot=foot,foot_src="box",
                             foot_box=foot,hits=[i for i,o in hits],static=run.stationary(hits,box)))
        data = dict(version=2,fps=4,frames=frames,registered=regs,
                    model=dict(name="YOLOv8l-worldv2",license="AGPL-3.0",
                               url="https://github.com/ultralytics/ultralytics",
                               prompt=", ".join(run.PROMPTS),imgsz=1280,conf=.15,iou=.45,agnostic_nms=True))
        print(name,[(o["id"],len(o["hits"]),o["static"]) for o in regs],flush=True)
        check_det.check(data,data)
        for ext in (".det.json",".json"):
            save(OUT/(name+ext),data)
        frames = frames[::-1]


def recover_gaps(frames,images,model,run,poly_for_track):
    """Re-infer a one-frame dropout on a tracked crop, without synthesizing boxes."""
    import cv2
    for i in range(1,len(frames)-1):
        previous = {o["id"]:o for o in frames[i-1]}
        after = {o["id"]:o for o in frames[i+1]}
        missing = (previous.keys() & after.keys()) - {o["id"] for o in frames[i]}
        for key in sorted(missing):
            ref = run.center(o["b"] for f in frames for o in f if o["id"]==key)
            cx,cy = (ref[0]+ref[2])/2,(ref[1]+ref[3])/2
            h,w = images[i].shape[:2]
            for scale in (.65,.46,.83,1.):
                width,height = int(w*scale),int(h*scale)
                x = max(0,min(w-width,round(cx*w-width/2)))
                y = max(0,min(h-height,round(cy*h-height/2)))
                crop = images[i][y:y+height,x:x+width]
                boxes = model.predict(crop,imgsz=1280,conf=.15,iou=.45,agnostic_nms=True,
                                      device="cpu",verbose=False)[0].boxes
                options = []
                for box,cls,score in zip(boxes.xyxy.tolist(),boxes.cls.tolist(),boxes.conf.tolist()):
                    if cls>=7 or ("chair" if cls<4 else "table")!=previous[key]["c"]:
                        continue
                    a,b,c,d = box
                    bb = [round(v,4) for v in ((x+a)/w,(y+b)/h,(x+c)/w,(y+d)/h)]
                    overlap = run.iou(ref,bb)
                    if overlap<.35 or any(run.iou(o["b"],bb)>.45 for o in frames[i]):
                        continue
                    foot = [round((bb[0]+bb[2])/2,4),bb[3]]
                    if cv2.pointPolygonTest(poly_for_track,tuple(foot),False)<0:
                        continue
                    options.append((overlap,dict(c=previous[key]["c"],id=key,s=round(score,4),
                                                 b=bb,foot=foot,crop_px=[x,y,width,height])))
                if options:
                    hit = max(options,key=lambda item:item[0])[1]
                    print("crop recovery",i,hit,flush=True)
                    frames[i].append(hit)
                    frames[i].sort(key=lambda o:o["id"])
                    break

def detect(store):

    import cv2
    cv2.setNumThreads(1)
    sys.path.insert(0,str(ROOT/"scripts/detect"))
    import run
    name,fix = CLIPS[store]
    g = json.loads((OUT/(name+".geo.json")).read_text(encoding="utf8"))
    poly = np.array(g["ground_poly"],np.float32)
    images = list(decode(name))
    for a,b in zip(images[::-1],decode(fix)):
        # Independent H.264 encodes can choose different quantizers.
        small = [cv2.resize(x,(240,138),interpolation=cv2.INTER_AREA) for x in (a,b)]
        diff = cv2.cvtColor(cv2.absdiff(*small),cv2.COLOR_BGR2GRAY)
        assert cv2.countNonZero(diff > 18) < 10
    model = run.load_model()
    frames = []
    for i,image in enumerate(images):
        boxes = model.predict(image,imgsz=1280,conf=.15,iou=.45,agnostic_nms=True,
                              device="cpu",verbose=False)[0].boxes
        frame = []
        for box,cls,score in zip(boxes.xyxyn.tolist(),boxes.cls.tolist(),boxes.conf.tolist()):
            if cls>=7:
                continue
            b = [round(v,4) for v in box]
            foot = [round((b[0]+b[2])/2,4),b[3]]
            if cv2.pointPolygonTest(poly,tuple(foot),False)>=0:
                frame.append(dict(c="chair" if cls<4 else "table",s=round(score,4),b=b,foot=foot))
        print(i,[(o["c"][0],o["foot"]) for o in frame],flush=True)
        frames.append(frame)
    track(frames,run)
    recover_gaps(frames,images,model,run,poly)
    export(store,frames,run)


if __name__=="__main__":
    main()




