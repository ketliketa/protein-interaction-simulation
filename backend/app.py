import os
import requests
from flask import Flask, request, jsonify, Response
from flask_cors import CORS
from fetch_structures import get_protein_structure_and_info, download_alphafold_structure
from docking import simulate_docking

app = Flask(__name__, static_folder=None)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024
CORS(app, origins=['https://protein-interaction-simulation-fron.vercel.app', 'http://localhost:3000', 'http://localhost:5500', 'http://127.0.0.1:5500'])

@app.get('/')
@app.get('/health')
def health():
    return jsonify(status='online', service='Protein Interaction API')

@app.post('/protein')
def protein():
    data = request.get_json(silent=True)
    name = data.get('protein') if isinstance(data, dict) else None
    if not isinstance(name, str) or not name.strip():
        return jsonify(error='Emri i proteinës mungon'), 400
    try:
        return jsonify(get_protein_structure_and_info(name))
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except requests.RequestException:
        return jsonify(error='UniProt ose AlphaFold nuk është i disponueshëm. Provo përsëri.'), 502

@app.post('/dock')
def dock():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error='Të dhënat mungojnë'), 400
    try:
        return jsonify(simulate_docking(data.get('file1'), data.get('file2')))
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except requests.RequestException:
        return jsonify(error='AlphaFold nuk është i disponueshëm. Provo përsëri.'), 502

@app.get('/static/<filename>')
def model(filename):
    if not filename.endswith('.pdb'):
        return jsonify(error='Skedar i pavlefshëm'), 400
    try:
        return Response(download_alphafold_structure(filename[:-4]), mimetype='text/plain')
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except requests.RequestException:
        return jsonify(error='AlphaFold nuk është i disponueshëm'), 502

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.environ.get('PORT', '5000')), debug=False)
