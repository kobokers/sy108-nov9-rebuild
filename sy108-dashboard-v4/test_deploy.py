import unittest,tempfile
from pathlib import Path
from deploy import deploy,FILES,BASE,BACKUP
class DeployTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);(self.root/'root').mkdir()
        for n,r in FILES.items():
            p=self.root/r;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes((BASE/'baseline'/n).read_bytes())
    def tearDown(self): self.tmp.cleanup()
    def verify(self,variant):
        for n,r in FILES.items(): self.assertEqual((self.root/r).read_bytes(),(BASE/variant/n).read_bytes())
    def test_install_repeat_rollback(self):
        deploy(self.root);self.verify('payload');deploy(self.root);self.verify('payload');deploy(self.root,True);self.verify('baseline');deploy(self.root,True);self.verify('baseline')
    def test_unknown_version_no_partial_write(self):
        r=self.root/FILES['sy108ca.js'];r.write_text('foreign');
        with self.assertRaises(ValueError):deploy(self.root)
        self.assertEqual((self.root/FILES['overview.js']).read_bytes(),(BASE/'baseline/overview.js').read_bytes());self.assertEqual(r.read_text(),'foreign')
    def test_missing_backup(self):
        with self.assertRaises(ValueError): deploy(self.root,True)
        self.verify('baseline')
    def test_backup_tamper(self):
        deploy(self.root);(self.root/BACKUP/'overview.js').write_text('bad')
        with self.assertRaises(ValueError):deploy(self.root,True)
        self.verify('payload')
if __name__=='__main__':unittest.main()
