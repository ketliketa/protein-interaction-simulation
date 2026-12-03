from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
import re
from fetch_structures import download_alphafold_structure

def _atoms(pdb):
    out = []
    for line in pdb.splitlines():
        if line.startswith('ATOM  ') and len(line) >= 54:
            try:
                out.append((line, float(line[30:38]), float(line[38:46]), float(line[46:54])))
            except ValueError:
                continue
    if not out:
        raise ValueError('Struktura nuk përmban atome të vlefshme')
    return out

def simulate_docking(file1, file2):
    ids = []
    for value in (file1, file2):
        if not isinstance(value, str) or not re.fullmatch(r'[A-Z0-9]{6,10}\.pdb', value):
            raise ValueError('Identifikues i pavlefshëm i proteinës')
        ids.append(value[:-4])
    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = list(pool.map(download_alphafold_structure, ids))
    groups = [_atoms(first), _atoms(second)]
    # Illustrative side-by-side placement, not physical docking.
    shift = max(a[1] for a in groups[0]) - min(a[1] for a in groups[1]) + 5.0
    lines = ['HEADER    EDUCATIONAL PROTEIN VISUALIZATION', 'REMARK    GEOMETRIC DEMO ONLY - NOT VALIDATED DOCKING']
    serial = 1
    for index, atoms in enumerate(groups):
        chain = 'AB'[index]
        for line, x, y, z in atoms:
            x += shift if index else 0
            lines.append(f'{line[:6]}{serial:5d}{line[11:21]}{chain}{line[22:30]}{x:8.3f}{y:8.3f}{z:8.3f}{line[54:]}')
            serial += 1
        lines.append('TER')
    lines.append('END')
    a, b = map(len, groups)
    analysis = {'binding_energy': 'N/A', 'contact_surface_area': 'N/A', 'interaction_strength': 'Vetëm vizualizim edukativ', 'potential_interactions': {k:'N/A' for k in ('hydrogen_bonds','hydrophobic_interactions','electrostatic_interactions','van_der_waals','covalent_bonds','disulfide_bridges')}, 'protein1_atoms': a, 'protein2_atoms': b, 'total_atoms': a+b, 'protein1_atoms_used': a, 'protein2_atoms_used': b, 'total_atoms_unified': a+b, 'new_binding_atoms': 0, 'stability_score': 'N/A', 'fusion_efficiency': 'N/A', 'structure_type': 'Dy proteina', 'analysis_summary': 'Ky është pozicionim gjeometrik edukativ. Energjia, lidhjet dhe stabiliteti nuk janë llogaritur.'}
    return {'status':'ok', 'message':'Vizualizimi u krijua', 'protein_1_file':file1, 'protein_2_file':file2, 'combined_structure_file':'combined.pdb', 'combined_pdb_content':'\n'.join(lines)+'\n', 'interaction_analysis':analysis, 'timestamp':datetime.now(timezone.utc).isoformat(), 'structure_type':'educational'}
