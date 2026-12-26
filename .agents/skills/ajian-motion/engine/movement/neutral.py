"""A procedural 51-joint A-pose for exchanging animation without a character mesh."""
import numpy as np

def build():
    ids, labels = [], {}
    par, T = [-1]*87, np.zeros((87,3))
    def joint(i, parent, name, offset):
        ids.append(i)
        labels[i]=name
        par[i]=parent
        T[i]=T[parent]+offset
    joint(1,0,'hips',[0,.91,0])
    joint(2,1,'spine',[0,.155,.008])
    joint(3,2,'chest',[0,.13,.009])
    joint(4,3,'neck',[0,.148,0])
    joint(5,4,'head',[0,.105,0])
    for s,j,side in [(-1,6,'left'),(1,32,'right')]:
        joint(j,3,side+'Shoulder',[s*.024,.115,0])
        joint(j+1,j,side+'UpperArm',[s*.092,-.029,0])
        joint(j+2,j+1,side+'LowerArm',[s*.108,-.207,0])
        joint(j+3,j+2,side+'Hand',[s*.13,-.155,.002])
        for f,digit in enumerate(['Index','Middle','Ring','Little','Thumb']):
            k=j+4+3*f
            origin=[s*.044,-.051,.029-.017*f] if f<4 else [s*.002,-.032,.03]
            joint(k,j+3,side+digit+('Proximal' if f<4 else 'Metacarpal'),origin)
            joint(k+1,k,side+digit+('Intermediate' if f<4 else 'Proximal'),
                  [s*.025,-.032,.002] if f<4 else [s*.017,-.026,.019])
            joint(k+2,k+1,side+digit+'Distal',[s*.015,-.018,.002] if f<4 else [s*.012,-.018,.011])
    for s,j,side in [(-1,69,'left'),(1,83,'right')]:
        joint(j,1,side+'UpperLeg',[s*.078,0,.01])
        joint(j+1,j,side+'LowerLeg',[s*.007,-.415,.028])
        joint(j+2,j+1,side+'Foot',[s*.005,-.42,-.038])
        joint(j+3,j+2,side+'Toes',[s*.006,-.05,.104])
    return ids,par,T,np.tile(np.eye(3),(len(T),1,1)),labels

ids,par,T,B,labels=build()
