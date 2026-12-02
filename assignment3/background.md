Improving the Clone Detection Algorithm
The CodeStreamConsumer suffers from a few issues that makes it less suitable for Big Data. The most obvious issue is of course that it hangs (at least for me) before it finishes processing all the files even in the relatively small Qualitas Corpus. This really isn’t very surprising, considering that the FileStorage class keeps all the processed files in memory. Not only that, to speed up processing it keeps a chunkified version of the file also in memory, essentially doubling the memory footprint of every file.

In fact, most of the time the original file is not needed once the initial processing is done, so we can and should offload all of that into a database. Studying the FileStorage class, it can easily be seen how this might be done.

I leave it as an exercise to the avid student to implement and measure what retrieving every file from the database each time a new file arrives for processing will do for the processing times. A middle ground would be to store the original file but keep the chunks in memory. This would at least reduce the memory footprint down to just one instance of each file. This is an improvement, but still not very Big Data of us. We can do better.

Hashing
A seemingly unrelated issue is that every chunk comparison requires CHUNKSIZE comparisons of SourceLines. As it turns out, the next improvement solves both of these problems, i.e. fewer comparisons and smaller memory footprint. One approach to reduce complex data to a small fixed-size comparable unit is through hashing. For example the music identification service Shahzam https://www.shazam.com/Links to an external site. uses hashing to store and match music (Nicely explained in a Youtube video How Shahzam Works:
https://youtu.be/kMNSAhsyiDgLinks to an external site.

).

The trick with hashing (which, by the way, the String.hashCode() method in Java fails at) is that for every unique input the hash function produces a single unique fingerprint. Thus, the same input always produce the same output, and no two inputs (which are different) produce the same output. So rather than having to compare data of some arbitrary size (CHUNKSIZE of source code, x seconds of noise, or the DNA of an extinct reptile), it is enough to compare the generated hash code to determine if the original data is the same.

+----------------------+
| Some lines of source |   
| data, for example    |   +------------+   +----------------------------------+
| a chunk of source    |-->| Hash       |-->| ede58a2363974547f4f0d2591352b1c9 |
| code.                |   | Function   |   +----------------------------------+
+----------------------+   +------------+
Learn more about hash functions:

Hashing: Why & How https://www.youtube.com/embed/yXmNmckX4sILinks to an external site.
Hash Tables and Hash Functions https://www.youtube.com/embed/KyUTuwz_b7QLinks to an external site.
Hashing: The Greatest Idea in Programming https://www.i-programmer.info/babbages-bag/479-hashing.htmlLinks to an external site.
O(n2)
In the current implementation, every file, indeed every chunk, is compared to every other file and chunk. This is the equivalent of using bubble sort, which is never a good idea and absolutely positively definitely never ever ever a good idea if you are planning to process Big Data. With hash functions we have introduced the idea of a “fingerprint”, and the logical next step is to keep a list of all fingerprints and where they came from. If the same fingerprint have two (or more) origins, it is a clone, which is what was to be shown. The data structure, for you algorithms and data structure nerds out there, is a Dictionary, where the key is the hash value of the chunk of code and the values are the locations where this key can be found.

    Key        - Values
|
+-- AEF623...  - File GH/line 4-8 
|                                    
+-- 1ED322...  - File AK/line 25-29, File AK/line 48-52
|                                                      
+-- GJHT55...  - File OB/line 12-16
|                                  
+-- MH6555...  - File NJ/line 56-60
|                                  
+-- 7878GF...  - File KI/line 4-9, File KI/line 88-92, File OO/line 4-9
|                                                                      
+-- 0D21HG...  - File MK/line 89-93              
|
The overall process for each file now becomes:

Generate chunks and transform each chunk into a hash value.
Add the tuple <hash value, file location> to the Dictionary Of All Chunks
Filter the Dictionary Of All Chunks so that only entries with more than one value remains. These are candidate Clones.
For each remaining file location, find all adjacent file locations and expand the candidate Clones accordingly.
Repeat until no more adjacent file locations. What remains are unique and expanded Clones.
For each Clone, use the file location to extract the original source code for the clone; add this to the Clone.
Add to list of identified Clones.
Repeat.
There is an opportunity to optimise in steps 2 and 3 so that we keep track of only the currently processed file. Otherwise, the expand function in step 4 will take much longer.

The implementation of hash tables such as this are usually quite optimised for finding elements (or where to write a new element), bringing these operations down to a best case Big-O complexity of O(log n) (which assumes that all your trees are balanced and the wind is blowing in the right direction. The bottom line is that we can’t really improve the writing any further).

From File-by-File to All-at-Once Analysis
The elephant in the room remains. We are still processing one file at the time, so the overall complexity is still stuck to the bubble-sort O(n^2) quagmire. This is kind of the whole point with this exercise: In order to get any further, we need to re-think the problem. The file is no longer the most appropriate data “atom”, even if we still have to start (and end) there. The algorithm we are looking for now would be to:

For All Files At Once, generate chunks and transform each chunk into a hash value.
For All Chunks (now only a hash value and a location), Add the tuple <hash value, file location> to the Dictionary Of All Chunks.
Filter the Dictionary Of All Chunks so that only entries with more than one value remains. These are candidate Clones.
For each remaining file location, find all adjacent file locations and expand the candidate Clones accordingly.
Repeat until no more adjacent file locations. What remains are unique and expanded Clones.
For each Clone, use the file location to extract the original source code for the clone; add this to the Clone.
Add to list of identified Clones.
It turns out we were almost there! Steps 1 and 2 are modified to work on all files at once, and the expand in step 4 remains a challenge.

Map and Reduce Before continuing, we need to introduce the functional programming concept of MapReduce (Also mentioned as a Cloud Architecture Pattern in the Cloud Provisioning and Orchestration part of the course). The basic trick is to stop thinking about iterations and procedures where you first do something and then do something else. Instead, with functional programming you spend more time describing what the input data looks like, and how you want the output data to look like. Once you know this, you write a function to get from the input data to the output data and map it onto your entire collection.

map() applies a given function element by element to a collection of elements and returns a collection of new (or modified) elements.
reduce() aggregates the list of results from map() into a single result.
These two simple principles (coupled with a bit of filter(), find() , exists() , etc.) are surprisingly versatile for data analysis problems. Sometimes (as with the clone detection algorithm discussed so far), the problem or the required input and output data formats need to be rephrased a bit, but once you do the world’s your oyster. Even better, map() can easily be parallelised since each element should be transformable by itself. The reduce() can also be parallelised, but this requires a bit more work. Being so very versatile, it is no surprise that you will find implementations of MapReduce in places such as databases and in many programming languages (such as lisp, of course, but also Java 8’s Streams API http://winterbe.com/posts/2014/07/31/java8-stream-tutorial-examples/Links to an external site., and in JavaScript https://www.sitepoint.com/map-reduce-functional-javascript/Links to an external site. ).

Let’s try to turn the previous algorithm into something MapReduceable. While we are at it, we also need to acknowledge that not all things should be solved by our programming. Some tasks are better left to a database.

Map
Transform
Input
Array of files
Output
Array of Chunks containing {filename, startLine, endLine, contentHash}
Comment
Technically, the output is an Array of Arrays of Chunks, but this is quickly flattened into an Array of Chunks.
Side Effect
Files is stored somewhere accessible (e.g. a database)
Reduce
Merge output from Transform map
Input
Array(s) of Chunks
Output
Dictionary of <contentHash , Array of Chunks>
Comment
Just storing the chunks to a database will take care of this step for us.
Filter
Match Detection
Input
Dictionary of <contentHash, Array of Chunks>
Output
Dictionary of <contentHash, Array of Chunks> where Array of Chunks has length > 1.
Comment
This is a simple database search.
Reduce
Expand
Input
Dictionary of <contentHash, Array of Chunks> where Array of Chunks has length > 1.
Output
Array of Clones containing Array of cloneInstances {filename, startLine, endLine}
Comment
As we will see, this is the real killer. We will study two ways of addressing this step.
Map
Format
Input
Array of Clones AND Access to files
Output
Array of Clones containing { Array of cloneInstances, sourceCode }
Comment
This is strictly not needed; the clones are already identified by the previous reduce, but can be solved with a database join.
Reduce
Merge output from Format map
Input
Array(s) of Clones
Output
Array of Clones
Comment
Only needed if the previous map is done in parallel.
A comment on the Filter Step: If we do decide to implement this ourselves instead of relying on a database, this can be done as a Map (returning null if Array.length == 1) or (better but less parallelisable) as a Reduce.

When parallelising a map() operation, the input is typically split into several parts, each of which is executed by a separate computing unit. In the extreme case there is one computing unit per entry in the input (e.g. when using Azure Functions or Amazon Lambdas). However, to minimise overhead costs of distributing data, running a function, and collecting the results, it may be desirable to instead distribute a block of data to each computing unit. With many frameworks, optimising the split size is an important step of fine-tuning the performance of a big data analysis.

With several computing units, each executing their own map() on a section of the data, it becomes evident that the outputs from each computing unit need to be merged. Not all MapReduce frameworks leave the data in a nice state; expect to see a series of Arrays simply concatenated together even if the next step requires the input data to be at least sorted.

Wisely, and slow. They stumble that run fast.
Shakespeare be damned, we do want this to run fast. And in parallel. And be distributable. So which programming language should we choose for this?

Until now, JavaScript have served us well. Map and Reduce are part of the standard feature set for JavaScript, and with Promises it is also possible to run the map() in parallel, but not distributed (granted, there are some open source packages for distributed MapReduce, but most of the ones I could find were last modified around 2018). Moreover, the general consensus of The Internet is that one does not reach for JavaScript when building a high performance computing solution. So let’s explore the options.

We could go down the rabbit hole and implement everything in C or C++ (std::transform and std::reduce were added in C++17), but I am not in the mood to go hunting for memory leaks, and distribution remains an issue.

Java? With Java 8 and the Streams API, there is a native implementation of MapReduce, as well as support for working with infinite data streams. Writing in Java would also have the benefit of opening up to many of the Apache Software Foundation’s data processing tools such as Hadoop https://hadoop.apache.org/Links to an external site., Spark https://spark.apache.org/Links to an external site., or Storm https://storm.apache.org/index.htmlLinks to an external site..

The downside with all three of these, in my humble opinion, is that none of them are ready to be released outside of a university lab. Setting them up and actually getting the master node and worker nodes to communicate is painful. There is no reliable list of which network ports that need to be open on each type of node in the network, the used network ports change between versions (even minor versions), and by default you need to essentially keep all ports above 10000 open (and hope that this is sufficient; the port to use for a particular job is assigned at random and sometimes you get a port number lower than 10000). Older versions communicated via unencrypted http requests without any authentication. And even when you do have everything up and running, Hadoop MapReduce will fail three times out of ten (I know: I have tested).

However.

The only other reasonable distributed computing alternative I have found is Disco http://discoproject.org/Links to an external site.. And then you have Python on your hands.

So Java it is. Or Clojure, since I feel adventurous. The benefit of using Clojure for this is that infinite data streams are inherent to the programming language instead of added as an afterthought, so the program code can focus on the problem at hand rather than juggling data to fit the right Java Enterprise Object model. And before you start complaining about your lack of experience in Clojure, consider the following “Master Foo and the Recruiter” Koan (more Unix Koans (some of which are hilariously outdated) can be found at: http://catb.org/~esr/writings/unix-koans/Links to an external site.):

A technical recruiter, having discovered that that the ways of Unix
hackers were strange to him, sought an audience with Master Foo to
learn more about the Way. Master Foo met the recruiter in the HR
offices of a large firm.

The recruiter said, “I have observed that Unix hackers scowl or become
annoyed when I ask them how many years of experience they have in a
new programming language. Why is this so?”

Master Foo stood, and began to pace across the office floor. The
recruiter was puzzled, and asked “What are you doing?”

“I am learning to walk,” replied Master Foo.

“I saw you walk through that door” the recruiter exclaimed, “and you
are not stumbling over your own feet. Obviously you already know how
to walk.”

“Yes, but this floor is new to me.” replied Master Foo.

Upon hearing this, the recruiter was enlightened.





cljDetector: All-at-Once Clone Detection
In this section we go through the implementation for our All-at-once Clone Detector. Please do spend some time to read this section and the included discussion of various design decisions. More importantly, do spend some time with the source code to acquaint yourself with it. Understanding this implementation helps you understand a key component of Big Data Processing: how to work with seemingly infinite data streams. While the overall clone detection algorithm has been described earlier, the same map/reduce concepts are applied at every step along the way to filter and transform data streams by treating each individual item in isolation (as much as possible; there are occasions where some form of state need to be kept, and the implementation introduces a few different solutions for these occasions).

In Containers/cljDetector you will find the All-at-once clone detector. To start this on the full QualitasCorpus, you may use the all-at-once.yaml file in the root directory as well. The source code for the program is found in Containers/cljDetector/src/cljdetector:

$ tree
.
├── core.clj
├── process
│   ├── expander.clj
│   └── source_processor.clj
└── storage
    └── storage.clj
where core.clj is the starting point (containing the -main function), and the other three files are packages dealing with (as their names imply) storage, processing of source files, and clone expansion. The -main function reads as follows:

(defn -main
  "Starting Point for All-At-Once Clone Detection
  Arguments:
   - Clear clears the database
   - NoRead do not read the files again
   - NoCloneID do not detect clones
   - List print a list of all clones"
  [& args]

  (maybe-clear-db args)
  (maybe-read-files args)
  (maybe-detect-clones args)
  (maybe-list-clones args)
  (ts-println "Summary")
  (storage/print-statistics))
which corresponds to the previously discussed MapReduce chain as follows:

(maybe-clear-db args) No correspondence, this is just there to optionally clear the database from previous attempts.
(maybe-read-files args) This is the first map “Transform” and the first reduce “Merge output from Transform map”.
(maybe-detect-clones args) The Filter “Match Detection” and the “Expand” reduce.
(maybe-list-clones args) The final “Format” map to join clones with their original files.
So far, so good. Let’s look at the maybe-read-files function next (since the others are shaped in more or less the same way this is as good an example as any):

(defn maybe-read-files [args]
  (when-not (some #{"NOREAD"} (map string/upper-case args))
    (ts-println "Reading and Processing files...")
    (let [chunk-param (System/getenv "CHUNKSIZE")
          chunk-size (if chunk-param (Integer/parseInt chunk-param) DEFAULT-CHUNKSIZE)
          file-handles (source-processor/traverse-directory source-dir source-type)
          chunks (source-processor/chunkify chunk-size file-handles)]
      (ts-println "Storing files...")
      (storage/store-files! file-handles)
      (ts-println "Storing chunks of size" chunk-size "...")
      (storage/store-chunks! chunks))))
If the list of command line arguments args , when transformed into upper-case, does not contain the word “NOREAD”, define some local variables (which will only be available inside the let statement):

chunk-param is just a step along the way to get a usable chunk-size
file-handles is a set of all files, i.e. the result of calling source-processor/traverse-directory . This is a lazy sequence, so no handles are actually created until needed (which will be in the call to source-processor/chunkify or maybe even in the storage/store-files! call).
chunks is a set of all chunks for all files. This is also a lazy sequence, so it will not be evaluated until it needs to be (in the call to storage/store-chunks! ). By convention, function names ending in an exclamation mark have side effects, in the case of storage/store-chunks! this side-effect is the storing of the results to the database.
Once the variables are defined, most of the processing have (at least nominally) been done and what remains is to store the results to the database. I say “nominally” because in fact none of the actual processing has happened yet; because of lazy sequences, the processing only happens in these last two calls to storage/store-files! and storage/store-chunks!.

The final piece of this function are the interspersed calls to our ts-println function to print timestamped status messages, and a whole lot of closing parentheses to back out of the let, the when-not, and the defn expressions.

First Run on full Qualitas Corpus
The results of running the first version of this program on the full Qualitas Corpus yields the following data on my laptop:

Processing Step	Database Collection	#Items	Processing Time
Reading and Processing Files	 	 	0 min
- Storing Files	files	132000	1 min
- Storing Chunks	chunks (size 20)	18 * 106	50 min
Identifying Clone Candidates	candidates	586000	15 min
Expanding Candidates	 	 	fails after +2h
- Storing Clones	clones	 	 
Yes, I ran this on my not at all very super impressive laptop that was still able to manage without any permanent damage other than to the CPU fan. I mention this just to forestall any arguments that your computer is too tiny to cope with big data.

An observation when correlating this data with the processes running on the computer during each step is that the database is using all available CPUs whereas Clojure (and its execution as a java virtual machine) is limited to two main processes. One of which I strongly suspect is the garbage collector. For cloud deployment, this implies that the database node will benefit from having multiple CPUs whereas the cljDetector can cope with a much smaller node. It also means that the database is most likely able to cope with the increased load that any parallelisation of the cljDetector can incur, and that it is worth studying ways of parallelising at least the map steps in the cljDetector.

Storing the files is quick, I suspect that Clojure can do a lot to help out with simple data transfers behind the scenes. Storing chunks is much slower, and I willingly grant that the source-processor/chunkify-file function can probably be much improved. The real improvement would however be to reduce the number of chunks per file, and one might be led to believe that the CHUNKSIZE parameter may help with this. However, since there is essentially one chunk created for each line in each file, the only difference is at the end of the file where you may create CHUNKSIZE fewer chunks per file.

Chunk 1: File lines 1 – 1 + CHUNKSIZE

Chunk 2: File lines 2 – 2 + CHUNKSIZE

…

Chunk n: File lines n – n + CHUNKSIZE

Chunk n+1 : File lines n+1 – n+1 + CHUNKSIZE

Thus, CHUNKSIZE only determines the size of the smallest possible clone. What may be impacted by the CHUNKSIZE is the hash encoding. I leave it as an exercise to the reader to investigate the effect of MD5-encoding chunks of different sizes.

However, the real killer is the “Expanding Candidates” step – not only because it fails to complete, but because it takes a long time to get to the point where it fails. This is discussed further below.

Expanding Elegantly but Inefficiently
The elegant way to expand clones is by using a reduce operation like so:

(defn expand-clones-elegantly [candidates]
  (reduce (fn [clones candidate]
            (let [{overlapping true remaining false} (group-by 
                                                      #(overlaps? candidate %)
                                                      clones)]
              (if (empty? overlapping)
                  (conj clones candidate)
                  (conj remaining (reduce merge-clones candidate overlapping)))
            )) [] candidates))
In plaintext: with every candidate, split the already found clones into two piles (This is what the group-by does; One that overlaps the new candidate (all elements where overlaps? evaluates to true) and one with all the remaining clones (where overlaps? evaluates to false ). If there are no overlapping clones, this is a new clone and is conjoined to the existing list of clones. Otherwise, we want to remove the overlapping clones (conveniently already done with the remaining list) and just store a new clone that merges all of the overlapping clones into one. Beautiful, isn't it? This is the version that fails above.

As it turns out, this introduces a performance antipattern called “The Ramp”. Every new candidate that does not overlap any existing clones will add one more item to the list of clones. Sometimes a few items are removed, but most of the time the list of clones just grow. The time it takes to group-by thus gets longer and longer all the time like a ramp: it starts out small but grows continually. Eventually something has to break:

Execution error (MongoCursorNotFoundException) at com.mongodb.operation.QueryHelper/translateCommandException (QueryHelper.java:27). bigdataanalytics-clone-detector-1 | Query failed with error code -5 and error message ’Cursor 7063045859606288607 not found on server dbstorage:27017’ on server dbstorage:27017

Why does the database throw an error in the expand-clones method? There are no database calls there. Hint: whenever possible Clojure tries to use lazy collections, meaning they are not generated straight off but only on an as-requested basis. This is part of why and how it is possible to work with infinite data series. The other clue is that the database connection defaults to recycling open cursors after 10 minutes, if a new candidate is not requested in more than 10 minutes the database is going to kill the connection. We could force Clojure’s hand and wrap the call to storage/identify-candidates! in a doall block, making sure that all candidates are in memory before we start the expand. However, we would still have the ramp antipattern in there, so the time per candidate is still going to grow and ultimately something else is going to break for us if we do try to throw Real Big Data (TM) onto this algorithm. Most likely our sanity will be the first to go.

Just to prove that there is nothing technically wrong with this algorithm, here is the execution data for only a part of the QualitasCorpus, i.e. only the Eclipse SDK:

Processing Step	Database Collection	#Items	Processing Time
Reading and Processing Files	 	 	0 min
- Storing Files	files	22634	< 1 min
- Storing Chunks	chunks (size 20)	3.3 * 106	10 min
Identifying Clone Candidates	candidates	39689	1 min
Expanding Candidates	 	 	5 min
- Storing Clones	clones	2515	< 1 min
So there. :-P

Expand with “Aleph-null Bottles of Beer”
The alternative to being elegant is inspired by an ancient song (who knew that this was Billy Bones’ true treasure!):

Lots and lots of candidates on the wall!
Take one down,
stretch it abound,
store it as a clone,
and remove what we found.

Translate this to Clojure, and we get the following:

(defn maybe-expand [dbconnection candidate]
  (loop [overlapping (storage/get-overlapping-candidates dbconnection candidate)
         clone candidate]
    (if (empty? overlapping)
      (do
        (storage/remove-overlapping-candidates! dbconnection (list candidate))
        clone)
      (let [merged-clone (reduce merge-clones clone overlapping)]
        (storage/remove-overlapping-candidates! dbconnection overlapping)
        (recur (storage/get-overlapping-candidates dbconnection merged-clone)
               merged-clone)))))

(defn expand-clones []
  (let [dbconnection (storage/get-dbconnection)]
    (loop [candidate (storage/get-one-candidate dbconnection)]
      (when candidate
        (storage/store-clone! dbconnection (maybe-expand dbconnection candidate))
        (recur (storage/get-one-candidate dbconnection))))))
Where:

In expand-clones we “take one down” as long as we can find one. maybe-expand “stretches it abound” and then we store it as a clone.
In maybe-expand we find any candidates that overlap and stretch our clone to encompass these too (in merged-clone). Removing all the “used” candidates from the database as we go, we then loop back to see if the newly stretched clone happen to overlap with any new candidates.
The two clojure commands loop and recur go hand in hand to overcome the principle of immutable data by replacing iterations with recursion.
The Execution time for the Expanding Candidates step with Eclipse SDK is now down to slightly over two minutes. me adjusts his tie and brushes off an imaginary speck of dust from his sleeve.

 ///   +------------------------------------------------------------------------+
 o o  <  I tried to crawl through the code and get an approximation of a mental |
  -    | map of what is going on in the code. I think I get the FP (elegant)    |
       | expander but you lost me with the beer. I understand the ramping       |
       | problem, but how is that actually solved? I can see that beer moved    |
       | the overlap detection from clojure space to a mongo query (in          |
       | get-overlapping-candidates ) and the clones are stored in the database |
       | instead of in memory. But is that the actual core of the solution, or  |
       | where is it?                                                           |
       +------------------------------------------------------------------------+
  _
_/_\_  +------------------------------------------------------------------------+
 o o  <  There are a number of factors that help us out here. First is that     |
  v    | only one candidate (and possible expansions) is kept in memory. Second |
       | is that we shift processing from clojure to the database, so the       |
       | database connection does not time out as easily.                       |
       |                                                                        |
       | But the biggest factor is, I think, that the bundle of joy             |
       | get-overlapping-candidates is essentially a series of filters (which   |
       | databases are really good at) where already the first $match quickly   |
       | reduces the number of elements to continue looking at.                 |
       |                                                                        | 
       | Also, for every successfully expanded clone the set of candidates      |
       | shrinks, whereas in the "elegant" solution we just get more and more   |
       | clones to match every new candidate with. If the database can execute  |
       | the query for the first clone candidate (and why shouldn't it, it is   |
       | after all just a set of filters), life is only going to get easier for |
       | every subsequent clone candidate.                                      |
       +------------------------------------------------------------------------+
Expand with Aggregation Pipeline

A third option, which we will not explore further, is to use an aggregation pipeline in MongoDB to do the expansion. We are already using an aggregation pipeline for parts of the expansion, but not for all of it:

(defn get-overlapping-candidates [conn candidate]
  (let [db (mg/get-db conn dbname)
        collname "candidates"
        clj-cand (from-db-object candidate true)]
    (mc/aggregate db collname
                  [{$match 
                    {"instances.fileName" 
                     {$all (map #(:fileName %) (:instances clj-cand))}}}
                   {$addFields {:candidate candidate}}
                   {$unwind "$instances"}
                   {$project 
                    {:matches
                     {$filter
                      {:input "$candidate.instances"
                       :cond
                       {$and 
                        [{$eq
                          ["$$this.fileName" "$instances.fileName"]}
                         {$or
                          [{$and 
                            [{$gt ["$$this.startLine" "$instances.startLine"]}
                             {$lte ["$$this.startLine" "$instances.endLine"]}]}
                           {$and
                            [{$gt ["$instances.startLine" "$$this.startLine"]}
                             {$lte ["$instances.startLine" "$$this.endLine"]}
                             ]}]}]}}}
                     :instances 1
                     :numberOfInstances 1
                     :candidate 1
                     }}
                   {$match {$expr {$gt [{$size "$matches"} 0]}}}
                   {$group {:_id "$_id"
                            :candidate {$first "$candidate"}
                            :numberOfInstances {$max "$numberOfInstances"}
                            :instances {$push "$instances"}}}
                   {$match {$expr 
                            {$eq 
                             [{$size "$candidate.instances"} "$numberOfInstances"]}}}
                   {$project {:_id 1 :numberOfInstances 1 :instances 1}}])))
An aggregation pipeline is (these days) MongoDB’s preferred way of doing map/reduce-like processing. How to read this is as a series of processing steps, e.g {$match} , {$addFields}, {$unwind}, {$project}, and {$group} where each step filters or transforms the data stream in some way. There is much to say about what can and can’t be done with an aggregation pipeline, a good starting point is the official documentation: https://www.mongodb.com/docs/manual/aggregation/Links to an external site.. Eventually it boils down to as long as the problem is defined in the right way, the data processing step becomes “easy”.

This option will not be explored further in this course, but it does deserve mentioning. Any data processing we can offload to the database is one thing less for our application to worry about, the database is excellent at juggling data streams, and has built-in support for parallelism (and even horizontal scaling).

If someone more well versed in the ins and outs of database wrangling than yours truly is willing to attempt this path, I shall be more than happy to update this document with how you did it.

 _____________________________
( SELECT COUNT(id) FROM Sheep )
 -----------------------------
        o   ^__^
         o  (oo)\_______
            (__)\       )\/\
                ||----w |
                ||     ||
Second Run on full Qualitas Corpus
Using the “Beer Expansion Algorithm” on the full Qualitas Corpus yields the following numbers:

Processing Step	Database Collection	#Items	Processing Time
Reading and Processing Files	 	 	0 min
- Storing Files	files	≃ 132000	1 min
- Storing Chunks	chunks (size 20)	≃ 18 * 106	~1h
Identifying Clone Candidates	candidates	≃ 586100	20 min
Expanding Candidates	 	 	 
- Storing Clones	clones	≃ 25000	6h 20 min
Notice 1: I don’t think it matters much since I had CPUs to spare but I had to participate in a Zoom call during the candidate expansion step, which may have slowed things down for me. To remember when it is time for you to run this exercise is to plan it so that you do not have to use the computer yourself at the same time.

Notice 2: During the expand-step it is now MongoDB processes that are consuming most CPU resources, but only on two CPUs. The Beer Expansion Algorithm has thus managed to push the workload to the database, but is still limited by how many and how quickly requests can be dispatched from the Clojure/Java processes. The need to parallelise the expansion algorithm thus remains. In fact, the expansion algorithm is already parallelisable by adding a second reduce step that consolidates any overlapping clones into one, much in the same way it is done for candidates today.

Notice 3: Adding indexes to the database for ~chunks.chunkHash~ and for ~candidates.instances.fileName~ improves execution time significantly (I thank a student in the 2023 course instance for this suggestion). This puts yet another nail in the coffin for Big Data; caring about old-school stuff is still the cheapest performance improvement one may make to an application.




