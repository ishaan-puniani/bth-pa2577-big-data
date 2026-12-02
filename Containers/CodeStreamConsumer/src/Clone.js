class Clone {

    constructor(sourceName, targetName, sourceChunk, targetChunk) {
        this.sourceName = sourceName;
        this.sourceStart = sourceChunk[0].lineNumber;
        this.sourceEnd = sourceChunk[sourceChunk.length -1].lineNumber;
        this.sourceChunk = sourceChunk;
        this.targetChunk = targetChunk; // Used during expansion so the target must also be contiguous

        this.targets = [{ name: targetName, startLine: targetChunk[0].lineNumber }];
    }

    equals(clone) {
        return this.sourceName == clone.sourceName &&
            this.sourceStart == clone.sourceStart &&
            this.sourceEnd == clone.sourceEnd;
    }

    addTarget(clone) {
        this.targets = this.targets.concat(clone.targets);
    }

    static #continues(chunk, nextChunk) {
        return chunk[chunk.length-1].lineNumber == nextChunk[nextChunk.length-2].lineNumber;
    }

    isNext(clone) {
        // The next clone must continue both in the source file and in the same target file,
        // otherwise e.g. two different matching constructors in the target would be glued together.
        return Clone.#continues(this.sourceChunk, clone.sourceChunk) &&
            this.targets[0].name == clone.targets[0].name &&
            Clone.#continues(this.targetChunk, clone.targetChunk);
    }

    maybeExpandWith(clone) {
        if (this.isNext(clone)) {
            this.sourceChunk = [...new Set([...this.sourceChunk, ...clone.sourceChunk])];
            this.targetChunk = [...new Set([...this.targetChunk, ...clone.targetChunk])];
            this.sourceEnd = this.sourceChunk[this.sourceChunk.length-1].lineNumber;
            //console.log('Expanded clone, now starting at', this.sourceStart, 'and ending at', this.sourceEnd);
            return true;
        } else {
            return false;
        }
    }
}

module.exports = Clone;
