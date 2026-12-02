Background:

All three themes must be completed to complete the course:

Cloud Provisioning and Deployment
The Business Case for Cloud Computing
Big Data Analytics
The course is divided across two source code repositories:

https://github.com/mickesv/ProvisioningDeployment.gitLinks to an external site. contains the instructions and source code for the Cloud Provisioning and Deployment, and the Business Case for Cloud Computing parts of the course.
https://github.com/mickesv/BigDataAnalytics.gitLinks to an external site. contains the instructions and source code for the Big Data Analytics part of the course.
This document covers the third of these themes, i.e. Big Data Analytics. The document is structured as a series of introductions to different topics mixed with hands-on tasks to exercise these topics.

The topic introductions and practical exercises are further punctuated by quizzes that (a) serve as checkpoints of important concepts that have been covered to that point, but also (b) introduce further reading material to deepen your understanding of the cloud computing business case. These quizzes are not marked, but serve as a learning aid; for you to summarise what you have learnt so far, and for us to keep track of your progress through the material.


This document is available in different formats:

as web pages on the course platform
as a pdf file
as a TeXInfo tutorial
The TeXInfo tutorial may require a bit more introduction. Access this version e.g. through the command info Big-Data-Analytics or in your favourite editor though C-u C-h i Big-Data-Analytics.info . Basic navigation in the document is done with the following keys (try info info for more details and further key commands):

<spc> (space) scroll forward
’b’ Beginning of current node
’e’ End of current node
’n’ Next node
’p’ Previous node
’u’ Up (usually (but not always) to the top index page)
<enter> on a cross reference to open it.




The first step is to ensure access to the Qualitas Corpus. For convenience, the corpus is available from an FTP server at BTH, but given the size we would rather not have you download it more often than you need to. Once you have downloaded it once, we are sure you will agree with us. Thus, we provide you with the basics to create a docker image with the sole purpose of downloading the Qualitas Corpus for you. Since the corpus should survive restarts of the docker container, we will be unpacking it in a separate docker volume, which we will keep and mount from different containers.

Tasks

Download the BigDataAnalytics repository:

git clone https://github.com/mickesv/BigDataAnalytics.gitLinks to an external site.  --config core.autocrlf=input 

Download the QualitasCorpus manually: https://bthse-my.sharepoint.com/:u:/g/personal/msv_bth_se/ETA72qrzdvtAkGqaXucVgVsB4obGzc1io_3oFPhO6qPgXg?e=KjhQQrLinks to an external site.
Unzip this archive and put the two tar-files in BigDataAnalytics/Data
Build the CorpusGetter image (found in Containers/CorpusGetter ) and tag it as corpusgetter
Create a volume for the Qualitas Corpus: docker volume create qc-volume
Run the corpusgetter image with the qc-volume mounted and instruct it to fetch the corpus: docker run -it -v qc-volume:/QualitasCorpus -v ./Data:/Download --name qc-getter corpusgetter ./qc-get.sh INSTALL
If all goes well, this should end by printing some statistics about the fetched corpus and then pause. If not, you can re-run the corpusgetter image without any commands, which will only print these statistics and then pause: docker run -it -v qc-volume:/QualitasCorpus --name qc-getter corpusgetter . Note that pressing any key will terminate the script and end the container, please do not do this yet.
In a separate terminal, enter the running container with docker exec -it qc-getter bash and browse around. Do spend some time to acquaint yourself with how the QualitasCorpus is structured, where to find the actual source code for the systems in it, and what else you can find for each system.


