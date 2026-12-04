import unittest,copy
from qualifier import qualify,semantic
BASE={'id':'fixture-001','kind':'research','provenance':'fixture-source','claims':[{'id':'c1','state':'verified','evidence':['e1']}],'evidence':[{'id':'e1','source':'fixture-observation'}],'inherits':[]}
class Tests(unittest.TestCase):
    def check(self,expected,patch=None,remove=None):
        x=copy.deepcopy(BASE);x.update(patch or {})
        if remove: del x[remove]
        self.assertEqual(qualify(x)['accepted'],expected)
    def test_valid(self): self.check(True)
    def test_missing(self): self.check(False,remove='provenance')
    def test_kind(self): self.check(False,{'kind':'unknown'})
    def test_type(self): self.check(False,{'id':123})
    def test_unsupported(self): self.check(False,{'claims':[{'id':'c1','state':'verified','evidence':[]}]})
    def test_hypothesis(self): self.check(True,{'claims':[{'id':'c1','state':'hypothesis','evidence':[]}]})
    def test_inheritance(self): self.check(False,{'inherits':['missing']})
    def test_extra(self): self.check(False,{'surprise':True})
    def test_repeat(self): self.assertEqual(qualify(BASE),qualify(copy.deepcopy(BASE)))
    def test_dangling(self): self.check(False,{'evidence':[]})
    def test_duplicate(self): self.check(False,{'evidence':BASE['evidence']*2})
    def test_blank(self): self.check(False,{'provenance':' '})
    def test_forged(self):
        x=copy.deepcopy(BASE);x['evidence'][0]['source']='forged';r=qualify(x);self.assertFalse(r['truthVerified']);self.assertFalse(r['authorityGranted'])
if __name__=='__main__': unittest.main()
