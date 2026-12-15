// Applique l'icône et les informations de version à l'exécutable Windows (sans Wine)
import * as ResEdit from 'resedit';
import * as PELibrary from 'pe-library';
import fs from 'fs';
const [exePath, icoPath, version] = process.argv.slice(2);
const exe = PELibrary.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map(i => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [a, b, c] = version.split('.').map(Number);
vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
  FileDescription: 'MAXI Plateforme', ProductName: 'MAXI Plateforme', CompanyName: 'MAXI INDUSTRIES',
  LegalCopyright: '© 2026 MAXI INDUSTRIES', OriginalFilename: 'MAXI Plateforme.exe', InternalName: 'MAXI Plateforme',
  FileVersion: version, ProductVersion: version });
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('Icône et version appliquées à', exePath);
