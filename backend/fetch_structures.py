import re
from html import escape
from functools import lru_cache
import requests

ACCESSION = re.compile(r'^[A-Z0-9]{6,10}$')
UNIPROT = 'https://rest.uniprot.org/uniprotkb'

@lru_cache(maxsize=8)
def download_alphafold_structure(uniprot_id):
    if not ACCESSION.fullmatch(uniprot_id):
        raise ValueError('UniProt ID i pavlefshëm')
    r = requests.get(f'https://alphafold.ebi.ac.uk/api/prediction/{uniprot_id}', timeout=12)
    if r.status_code == 404:
        raise ValueError(f'Nuk u gjet strukturë AlphaFold për {uniprot_id}')
    r.raise_for_status()
    predictions = r.json()
    url = next((p.get('pdbUrl') for p in predictions if p.get('pdbUrl')), None)
    if not url or not url.startswith('https://alphafold.ebi.ac.uk/'):
        raise ValueError('Nuk u gjet skedari PDB')
    r = requests.get(url, timeout=15)
    r.raise_for_status()
    pdb = r.text
    if len(pdb) > 900000 or not any(l.startswith('ATOM  ') for l in pdb.splitlines()):
        raise ValueError('Struktura nuk mbështetet nga versioni demo')
    return pdb

def analyze_pdb_structure(pdb):
    atoms = [l for l in pdb.splitlines() if l.startswith('ATOM  ') and len(l) >= 66]
    chains = sorted({l[21].strip() for l in atoms})
    scores = []
    for l in atoms:
        try:
            if l[12:16].strip() == 'CA':
                scores.append(float(l[60:66]))
        except ValueError:
            pass
    return {'atom_count': len(atoms), 'amino_acids': sorted({l[17:20].strip() for l in atoms}), 'chains': chains, 'chain_count': len(chains), 'resolution': 'N/A (AlphaFold)', 'structure_quality': f'pLDDT mesatare: {sum(scores)/len(scores):.1f}' if scores else 'N/A'}

def get_protein_structure_and_info(protein_name):
    name = protein_name.strip()
    if not name or len(name) > 120:
        raise ValueError('Vendos një emër ose UniProt ID të vlefshëm')
    entry = None
    if ACCESSION.fullmatch(name.upper()):
        r = requests.get(f'{UNIPROT}/{name.upper()}.json', timeout=12)
        if r.ok:
            entry = r.json()
    if entry is None:
        r = requests.get(f'{UNIPROT}/search', params={'query': name, 'format': 'json', 'size': 1}, timeout=12)
        r.raise_for_status()
        results = r.json().get('results', [])
        if not results:
            raise ValueError('Proteina nuk u gjet në UniProt')
        entry = results[0]
    uid = entry['primaryAccession']
    pdb = download_alphafold_structure(uid)
    desc = entry.get('proteinDescription', {})
    label = desc.get('recommendedName') or next(iter(desc.get('submissionNames', [])), {})
    function = next((t.get('value') for c in entry.get('comments', []) if c.get('commentType') == 'FUNCTION' for t in c.get('texts', []) if t.get('value')), 'N/A')
    info = {'uniprot_id': uid, 'name': escape(label.get('fullName', {}).get('value', uid)), 'organism': escape(entry.get('organism', {}).get('scientificName', 'N/A')), 'function': escape(function), 'length': entry.get('sequence', {}).get('length', 0), **analyze_pdb_structure(pdb)}
    # The frontend treats file_path as an opaque identifier; no disk is required.
    return {'file_path': f'{uid}.pdb', 'pdb_text': pdb, 'info': info}
