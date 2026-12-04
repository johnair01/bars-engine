import unittest
from provisioning_contract import validate,fingerprint

class ProvisioningContractTests(unittest.TestCase):
    def setUp(self):
        self.raw=dict(instrument='node-development',recipe='first-light-002',revision='a'*40,idempotencyKey='qualification-0001')
    def test_valid(self):
        self.assertEqual(validate(self.raw),self.raw)
        self.assertEqual(fingerprint(self.raw),fingerprint(dict(reversed(list(self.raw.items())))))
    def test_unknown_fields(self):
        for field in ['command','argv','url','destination','environment','activate','sudo']:
            with self.subTest(field=field),self.assertRaises(ValueError):
                validate(dict(self.raw,**{field:'anything'}))
    def test_invalid_values(self):
        for field,value in [('revision','../main'),('recipe','arbitrary-shell'),('instrument','root'),('idempotencyKey','../escape'),('revision',True)]:
            with self.subTest(field=field),self.assertRaises(ValueError):
                validate(dict(self.raw,**{field:value}))
    def test_fingerprint_changes(self):
        self.assertNotEqual(fingerprint(self.raw),fingerprint(dict(self.raw,revision='b'*40)))
