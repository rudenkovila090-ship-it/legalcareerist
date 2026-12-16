import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from . import deploy as d


class ReleaseTest(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.root = root
        settings = patch.multiple(d, create=True, STATE=root, SERVER=root/'server', WEB=root/'web')
        settings.start()
        self.addCleanup(settings.stop)
        d.WEB.mkdir()
        (d.SERVER/'data').mkdir(parents=True)
        self.code = d.SERVER/'index.js'
        self.index = d.WEB/'index.html'
        self.code.write_bytes(b'old')
        self.index.write_bytes(b'home')
        self.cfg = d.snapshot('old')
        self.files = [(self.code,b'old',b'new'), (self.index,b'home',b'next')]

    def test_success(self):
        with patch.object(d,'restart') as restart, patch.object(d,'api'), patch.object(d,'get',return_value=b'next'):
            d.publish(self.files,self.cfg,'new')
        restart.assert_called_once()
        self.assertEqual(self.code.read_bytes(), b'new')
        self.assertEqual(json.loads((self.root/'current').read_text()),d.snapshot('new'))
        self.assertFalse((self.root/'pending').exists())

    def test_rollback(self):
        new = d.WEB/'new.js'
        with patch.object(d,'restart') as restart, patch.object(d,'api',side_effect=RuntimeError):
            with self.assertRaises(RuntimeError):
                d.publish([(new,None,b'js')]+self.files,self.cfg,'bad')
        self.assertEqual(restart.call_count,2)
        self.assertEqual(self.code.read_bytes(), b'old')
        self.assertEqual(self.index.read_bytes(), b'home')
        self.assertFalse(new.exists())
        self.assertEqual((self.root/'failed').read_text(),'bad')

    def test_static_only(self):
        with patch.object(d,'restart') as restart, patch.object(d,'api'), patch.object(d,'get',return_value=b'next'):
            d.publish(self.files[1:],self.cfg,'new')
        restart.assert_not_called()

    def test_protect_data(self):
        for path in [b'server/.env',b'server/data/billing.json',b'server/package-lock.json']:
            with patch.object(d,'git',return_value=path+b'\0'), self.assertRaises(RuntimeError):
                d.changes('old','new')

    def test_routes(self):
        with patch.object(d,'git',return_value=b'server/lib/menu.js\0src/data/events.ts\0docs/readme.md\0'):
            self.assertEqual(d.changes('old','new'),(['server/lib/menu.js'],['event-catalog.json'],True))

    def test_drift(self):
        self.code.write_bytes(b'local edit')
        with patch.object(d,'changes',return_value=(['server/index.js'],[],False)), \
             patch.object(d,'blob',side_effect=[b'old',b'new']), self.assertRaises(RuntimeError):
            d.plan('old','new',self.cfg,self.root)
        self.assertEqual(self.code.read_bytes(), b'local edit')

    def test_escape(self):
        (d.WEB/'assets').symlink_to(d.SERVER)
        with self.assertRaises(RuntimeError):
            d.checked(d.WEB,'assets/index.js')

    def test_approval(self):
        record = dict(html_url='run',head_sha='sha',head_branch='production',event='push',path=d.WORKFLOW,
                      head_repository={'full_name':d.REPO},status='completed',conclusion='success')
        with patch.object(d,'run',side_effect=lambda *a:json.dumps({'workflow_runs':[record]})):
            self.assertTrue(d.verified('sha'))
            self.assertFalse(d.verified('other'))
            record['conclusion']='failure'
            with self.assertRaises(RuntimeError):
                d.verified('sha')

    def linked(self, relative=False):
        target = self.root/'persistent'/'data'
        target.parent.mkdir()
        alias = d.SERVER/'data'
        alias.rename(target)
        alias.symlink_to('../persistent/data' if relative else target)
        return target

    def test_shared_catalog_publication(self):
        data = self.linked()
        p = data/'material-catalog.json'
        p.write_bytes(b'[]')
        cfg = d.snapshot('old')
        self.assertEqual(d.catalog(d.pinned_data(cfg), p.name), p)
        with patch.object(d,'restart') as restart, patch.object(d,'api'), patch.object(d,'get',return_value=b'home'):
            d.publish([(p,b'[]',b'[{}]')],cfg,'new')
        restart.assert_called_once()
        self.assertEqual(json.loads((self.root/'current').read_text()), d.snapshot('new'))
        self.assertTrue((d.SERVER/'data').is_symlink())

    def test_relative_and_replaced_directory(self):
        target = self.linked(relative=True)
        cfg = d.snapshot('old')
        self.assertEqual(d.pinned_data(cfg),target)
        target.rename(self.root/'previous')
        target.mkdir()
        with self.assertRaises(RuntimeError):
            d.pinned_data(cfg)

    def test_no_file_links(self):
        data = self.linked()
        (data/'material-catalog.json').symlink_to(self.code)
        with self.assertRaises(RuntimeError):
            d.snapshot('old')

    def test_retargeted_alias(self):
        self.linked()
        cfg = d.snapshot('old')
        other = self.root/'data'
        other.mkdir()
        alias = d.SERVER/'data'
        alias.unlink()
        alias.symlink_to(other)
        with self.assertRaises(RuntimeError):
            d.publish(self.files,cfg,'new')
        self.assertEqual(self.code.read_bytes(),b'old')

    def test_reject_other_files(self):
        with self.assertRaises(RuntimeError):
            d.catalog(d.pinned_data(self.cfg),'event-leads.json')
