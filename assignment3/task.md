Assignment Task: Implementing Monitoring
It is time for you to contribute to this project. As it stands, the cljDetector prints status updates together with timestamps to the terminal (ignore, if you please, that the timestamps are usually off by some hours; you can fix this with the Dockerfile but it is not necessary).

However, it does not provide any way to monitor the progress within each processing step, which processes that are currently consuming most CPU, or any fine-grained statistics such as the time to create a chunk or the time to expand each clone. Moreover, if cljDetector were to run at a cloud provider somewhere, it may not be possible to monitor terminal output either.

This is where you come in. Since we have the database, and since each processing step incrementally add data to this database, we can use this to monitor progress from a separate process. In fact, you can do this already now in a separate terminal by running mongosh on the database node and query the database directly. With a small modification, the status updates (which all use the cljDetector.core/ts-println method) can also be written to a collection in the database so that we have access to them too.

Tasks

Modify cljDetector.core/ts-println to also add the timestamp and message to the database with a call to a new method storage/addUpdate! . Implement the addUpdate! method in storage.clj so that messages are stored in the new collection statusUpdates.
Implement a separate Docker Container – in your own choice of programming language – that monitors the database and regularly updates with the current count of [files chunks candidates clones] , as well as any new statusUpdates. Call this Container MonitorTool .
Implement monitoring so that you regularly sample the [files chunks candidates clones] and calculate statistics of the processing time at each time interval. You want to be able to answer questions such as whether the processing time to create a new unit (e.g. a chunk or a clone) increases or decreases with the number of already processed units, and whether the processing time changes linearly or exponentially.
Visualising these collected statistics can be done as you please, e.g. text-only in a terminal or by implementing a tiny web app. Do note that identifying trends in processing times will be more challenging with text-only output; graphs can help here.
Modify all-at-once.yaml so that your container starts alongside with cljDetector and attaches to the database.
Run all-at-once.yaml on the full Qualitas Corpus and collect statistics through your MonitorTool.
