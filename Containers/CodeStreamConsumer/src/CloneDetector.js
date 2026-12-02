const emptyLine = /^\s*$/;
const oneLineComment = /\/\/.*/;
const oneLineMultiLineComment = /\/\*.*?\*\//; 
const openMultiLineComment = /\/\*+[^\*\/]*$/;
const closeMultiLineComment = /^[\*\/]*\*+\//;

const SourceLine = require('./SourceLine');
const FileStorage = require('./FileStorage');
const Clone = require('./Clone');

const DEFAULT_CHUNKSIZE=5;

class CloneDetector {
    // Environment variables are strings; parse so that i+chunkSize is arithmetic, not string concatenation.
    #myChunkSize = parseInt(process.env.CHUNKSIZE, 10) || DEFAULT_CHUNKSIZE;
    #myFileStore = FileStorage.getInstance();

    constructor() {
    }

    // Private Methods
    // --------------------
    #filterLines(file) {
        let lines = file.contents.split('\n');
        let inMultiLineComment = false;
        file.lines=[];

        for (let i = 0; i < lines.length; i++) {
            let line = lines[i];

            if ( inMultiLineComment ) {
                if ( -1 != line.search(closeMultiLineComment) ) {
                    line = line.replace(closeMultiLineComment, '');
                    inMultiLineComment = false;
                } else {
                    line = '';
                }
            }

            line = line.replace(emptyLine, '');
            line = line.replace(oneLineComment, '');
            line = line.replace(oneLineMultiLineComment, '');
            
            if ( -1 != line.search(openMultiLineComment) ) {
                line = line.replace(openMultiLineComment, '');
                inMultiLineComment = true;
            }

            file.lines.push( new SourceLine(i+1, line.trim()) );
        }
       
        return file;
    }

    #getContentLines(file) {
        return file.lines.filter( line => line.hasContent() );        
    }


    #chunkify(file) {
        let chunkSize = this.#myChunkSize;
        let lines = this.#getContentLines(file);
        file.chunks=[];

        for (let i = 0; i <= lines.length-chunkSize; i++) {
            let chunk = lines.slice(i, i+chunkSize);
            file.chunks.push(chunk);
        }
        return file;
    }
    
    #chunkMatch(first, second) {
        let match = true;

        if (first.length != second.length) { match = false; }
        for (let idx=0; idx < first.length; idx++) {
            if (!first[idx].equals(second[idx])) { match = false; }
        }

        return match;
    }

    // A chunk's textual key; two chunks match exactly when their keys are equal.
    #chunkKey(chunk) {
        return chunk.map( line => line.content ).join('\n');
    }

    #filterCloneCandidates(file, compareFile) {
        // For each chunk in file.chunks, find all matching chunks in compareFile.chunks
        // and create one Clone per matching pair.
        //
        // Instead of comparing every chunk against every chunk (O(n*m)), index the
        // compareFile chunks by their content once (O(m)) and look each chunk up (O(n)).
        // #chunkMatch() is still used to confirm each candidate.
        let index = new Map();
        for (let chunk of compareFile.chunks || []) {
            let key = this.#chunkKey(chunk);
            if (!index.has(key)) { index.set(key, []); }
            index.get(key).push(chunk);
        }

        let newInstances = (file.chunks || [])
            .map( chunk => (index.get(this.#chunkKey(chunk)) || [])
                  .filter( candidate => this.#chunkMatch(chunk, candidate) )
                  .map( candidate => new Clone(file.name, compareFile.name, chunk, candidate) ))
            .flat();

        return newInstances;
    }

    #expandCloneCandidates(clones) {
        // For every clone (in source order), try to expand an already accumulated clone with it.
        // If one could be expanded, the clone is consumed; otherwise it becomes a new root clone.
        // Since clones arrive in source-line order, only forward expansion is needed.
        return clones.reduce( (accumulator, clone) => {
            let expanded = accumulator.find( root => root.maybeExpandWith(clone) );
            if (!expanded) { accumulator.push(clone); }
            return accumulator;
        }, []);
    }

    #consolidateClones(file) {
        // Merge clones that cover the same source lines into one Clone with several targets.
        file.instances = file.instances.reduce( (accumulator, clone) => {
            let existing = accumulator.find( c => c.equals(clone) );
            if (existing) {
                existing.addTarget(clone);
            } else {
                accumulator.push(clone);
            }
            return accumulator;
        }, []);

        return file;
    }
    

    // Public Processing Steps
    // --------------------
    preprocess(file) {
        return new Promise( (resolve, reject) => {
            if (!file.name.endsWith('.java') ) {
                reject(file.name + ' is not a java file. Discarding.');
            } else if(this.#myFileStore.isFileProcessed(file.name)) {
                reject(file.name + ' has already been processed.');
            } else {
                resolve(file);
            }
        });
    }

    transform(file) {
        file = this.#filterLines(file);
        file = this.#chunkify(file);
        return file;
    }

    matchDetect(file) {
        let allFiles = this.#myFileStore.getAllFiles();
        file.instances = file.instances || [];
        for (let f of allFiles) {
            // 1. Find all equal chunks in file and f. Represent each matching pair as a Clone.
            let candidates = this.#filterCloneCandidates(file, f);

            // 2. Expand consecutive clones into as-long-as-possible clones.
            //    Done per compared file f, so a clone against f is never glued onto
            //    a clone against some other file.
            candidates = this.#expandCloneCandidates(candidates);

            file.instances = file.instances.concat(candidates);
        }

        // 3. If the same source lines are cloned in several places, consolidate into one Clone.
        file = this.#consolidateClones(file);

        return file;
    }

    pruneFile(file) {
        delete file.lines;
        delete file.instances;
        return file;
    }
    
    storeFile(file) {
        this.#myFileStore.storeFile(this.pruneFile(file));
        return file;
    }

    get numberOfProcessedFiles() { return this.#myFileStore.numberOfFiles; }
}

module.exports = CloneDetector;
