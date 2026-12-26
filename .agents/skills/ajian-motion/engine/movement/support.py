from .motor import *
def mass_estimate(p,D):
 # Segment-weighted visual balance diagnostic. Body dimensions (not calibrated segment inertias).
 pelvis=p[1];shoulder=(p[6]+p[32])*.5;head=p[5]+mv(D[5],[0,.051,.021])
 total=(.55*pelvis+.45*shoulder)*.47+.075*head
 for w,k in [(9,69),(35,83)]:
  total+=.026*(.57*p[w-2]+.43*p[w-1])+.016*(.57*p[w-1]+.43*p[w])+.006*(p[w]*.38+p[w+6]*.62)
  leg=.66*(.58*p[k]+.42*p[k+1])+.27*(.57*p[k+1]+.43*p[k+2])+.07*(p[k+2]+p[k+3])*.5
  total+=.1795*leg
 return total
def arch(t,start,end):
 u=np.clip((t-start)/(end-start),0,1)
 return 64*u**3*(1-u)**3
